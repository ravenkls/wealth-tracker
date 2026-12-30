import { transactionSources } from "./endute-transactions";
import { ledgerEntries } from "./ledger";
import { merchantName, ruleId, ruleInput, ruleMatcher, type TransactionRule } from "./rules";
import type { TransactionRange } from "../storage/endute-transactions";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { categoryRole, categoryRoles } from "@wealth/domain";
import {
  GeminiError,
  type CategorisationProvider,
  type PurchaseCategory,
} from "../integrations/gemini";
import type { WealthStore } from "../storage/records";
import type { ClassificationBatch } from "../storage/categorisation";
import { InputError } from "./snapshot-service";
import type { StoredEnduteTransaction } from "../storage/endute-transactions";

export const categoriesInput = z
  .object({
    expectedVersion: z.number().int().min(0),
    recategorise: z.boolean().default(false),
    categories: z
      .array(
        z.object({
          id: z.uuid(),
          name: z.string().trim().min(1).max(80),
          budgetCategory: z.string().trim().max(80).nullable().default(null),
          // Left out, a category keeps the role it already has, so older clients can't reset it.
          countsAs: z.enum(categoryRoles).optional(),
        }),
      )
      .max(50),
  })
  .superRefine((input, ctx) => {
    if (
      new Set(input.categories.map((c) => c.id)).size !== input.categories.length ||
      new Set(input.categories.map((c) => c.name.toLowerCase())).size !== input.categories.length
    )
      ctx.addIssue({ code: "custom", message: "Category names and IDs must be unique." });
    if (input.recategorise && !input.categories.length)
      ctx.addIssue({ code: "custom", message: "Add a category before recategorising." });
  });
// The ledger's entries are small, so one response carries several stored pages of 500.
const ledgerPages = 4;
export class CategorisationService {
  constructor(
    private readonly store: WealthStore,
    private readonly provider: CategorisationProvider,
    private readonly configured: boolean,
    private readonly model = "gemini-3.1-flash-lite",
  ) {}
  private async connected(owner: string) {
    const sources = await transactionSources(this.store, owner);
    return !!sources.endute || !!sources.monzo.length;
  }
  private async requireConnection(owner: string) {
    if (!(await this.connected(owner)))
      throw new InputError("Connect Monzo or Endute to manage transaction categories.");
  }
  async status(owner: string) {
    await this.requireConnection(owner);
    const [config, pending, batches, rebuild, state] = await Promise.all([
      this.store.categorisation.config(owner),
      this.store.categorisation.pending(owner, 2001),
      this.store.categorisation.batches(owner),
      this.store.categorisation.rebuild(owner),
      this.store.categorisation.workState(owner),
    ]);
    const processing = new Set(
      batches.flatMap((b) => b.items.slice(b.nextIndex ?? 0).map((i) => i.id)),
    );
    return {
      ...config,
      categories: config.categories.map((category) => ({
        id: category.id,
        name: category.name,
        budgetCategory: category.budgetCategory ?? null,
        countsAs: categoryRole(category),
      })),
      configured: this.configured,
      queued: pending.items.filter((i) => !processing.has(i.id)).length,
      moreQueued: pending.more,
      processing: processing.size,
      batches: batches.length,
      uncertain: batches.some((b) => b.phase === "uncertain"),
      rebuilding: !!rebuild && !rebuild.done,
      error: state?.error ?? null,
      lastRunAt: state?.lastRunAt ?? null,
    };
  }
  async save(owner: string, input: z.input<typeof categoriesInput>) {
    await this.requireConnection(owner);
    const parsed = categoriesInput.parse(input);
    const current = await this.store.categorisation.config(owner);
    const roles = new Map(current.categories.map((c) => [c.id, categoryRole(c)]));
    return this.store.categorisation.save(
      owner,
      parsed.categories.map(({ countsAs, ...category }) => {
        const role = countsAs ?? roles.get(category.id) ?? "spending";
        return role === "spending" ? category : { ...category, countsAs: role };
      }),
      parsed.expectedVersion,
      parsed.recategorise || (current.version === 0 && !!parsed.categories.length),
    );
  }
  async recategorise(owner: string, expectedVersion: number) {
    const config = await this.store.categorisation.config(owner);
    return this.save(owner, { categories: config.categories, expectedVersion, recategorise: true });
  }
  async manual(
    owner: string,
    input: {
      accountId: string;
      transactionId: string;
      categoryId: string | null;
      expectedVersion: number;
    },
  ) {
    await this.requireConnection(owner);
    const config = await this.store.categorisation.config(owner);
    if (!config.version) throw new InputError("Create your categories first.");
    if (input.categoryId && !config.categories.some((c) => c.id === input.categoryId))
      throw new InputError("Choose an existing category.");
    const id = `${input.accountId}#${input.transactionId}`;
    // Only permit IDs belonging to transactions stored for this user.
    if (!(await this.store.transactions.identities(owner, [id])).has(id))
      throw new InputError("Transaction not found.");
    await this.store.categorisation.manual(
      owner,
      id,
      input.categoryId,
      input.expectedVersion,
      config,
    );
  }
  /** What every row of a request is read against: the categories and the rules. */
  private async reference(owner: string) {
    const [config, rules] = await Promise.all([
      this.store.categorisation.config(owner),
      this.store.rules.list(owner),
    ]);
    return { config, match: ruleMatcher(rules.map((record) => record.data)) };
  }
  private async categorised(
    owner: string,
    rows: StoredEnduteTransaction[],
    { config, match }: Awaited<ReturnType<CategorisationService["reference"]>>,
  ) {
    const ids = rows.map((row) => `${row.accountId}#${row.id}`);
    const [classifications, identities] = await Promise.all([
      this.store.categorisation.classifications(owner, ids),
      this.store.transactions.identities(owner, ids),
    ]);
    return rows.map((row) => {
      const result = classifications.get(`${row.accountId}#${row.id}`);
      const identity = identities.get(`${row.accountId}#${row.id}`);
      const rule = match(row);
      // Precedence: a manual choice on the transaction, then a rule, then Gemini.
      const ruledId =
        result?.source !== "manual" && rule?.action.type === "category"
          ? rule.action.categoryId
          : null;
      const ruled = config.categories.find((c) => c.id === ruledId);
      const category = ruled ?? config.categories.find((c) => c.id === result?.categoryId);
      return {
        ...row,
        merchant: merchantName(row),
        excluded: identity?.excluded ?? rule?.action.type === "exclude",
        customCategory: category?.name ?? null,
        countsAs: category ? categoryRole(category) : ("spending" as const),
        classification: result
          ? { ...result, categoryId: category?.id ?? null }
          : ruled
            ? { categoryId: ruled.id, version: 0 }
            : null,
        rule: rule ? ruleId(rule) : null,
        categorisationStatus: ruled
          ? "rule"
          : result?.failed
            ? "failed"
            : !result
              ? "pending"
              : result.source === "manual"
                ? "manual"
                : result.generation !== config.generation || result.digest !== identity?.digest
                  ? "pending"
                  : "complete",
      };
    });
  }
  async list(owner: string, cursor?: string, range?: TransactionRange, limit = 50) {
    await this.requireConnection(owner);
    const [page, reference] = await Promise.all([
      this.store.transactions.list(owner, cursor, limit, range),
      this.reference(owner),
    ]);
    return { ...page, rows: await this.categorised(owner, page.rows, reference) };
  }
  async rules(owner: string) {
    await this.requireConnection(owner);
    return (await this.store.rules.list(owner))
      .map((record) => ({
        id: record.id,
        version: record.version,
        ...record.data,
        direction: record.data.direction ?? "any",
      }))
      .sort((a, b) => a.merchant.localeCompare(b.merchant));
  }
  async saveRule(owner: string, input: unknown) {
    await this.requireConnection(owner);
    const parsed = ruleInput.parse(input);
    if (parsed.action.type === "category") {
      const { categoryId } = parsed.action;
      if (
        !(await this.store.categorisation.config(owner)).categories.some((c) => c.id === categoryId)
      )
        throw new InputError("Choose an existing category.");
    }
    const id = ruleId(parsed);
    const existing = await this.store.rules.list(owner);
    if (existing.length >= 200 && !existing.some((record) => record.id === id))
      throw new InputError("Up to 200 rules can be saved.");
    const rule: TransactionRule = { ...parsed, createdAt: new Date().toISOString() };
    await this.store.rules.upsert(owner, id, rule);
    return { id };
  }
  async deleteRule(owner: string, id: string, expectedVersion: number) {
    await this.requireConnection(owner);
    await this.store.rules.remove(owner, id, expectedVersion);
  }
  /**
   * Up to four stored pages a request. A page can only be asked for once the one before it has
   * been read, so each is categorised while the next is on its way.
   */
  async ledger(owner: string, range: TransactionRange, cursor?: string) {
    await this.requireConnection(owner);
    const reference = this.reference(owner);
    const pages: Promise<Awaited<ReturnType<CategorisationService["categorised"]>>>[] = [];
    let next = cursor ?? null;
    try {
      for (let read = 0; read < ledgerPages; read++) {
        const page = await this.store.transactions.list(owner, next ?? undefined, 500, range);
        pages.push(reference.then((shared) => this.categorised(owner, page.rows, shared)));
        next = page.nextCursor;
        if (!next) break;
      }
      return { entries: ledgerEntries((await Promise.all(pages)).flat()), nextCursor: next };
    } finally {
      // Whatever failed first is the error; nothing is left to fail unheard after it.
      await Promise.allSettled([reference, ...pages]);
    }
  }
  async work(owner: string) {
    if (((await this.store.categorisation.workState(owner))?.retryAfter ?? 0) > Date.now()) return;
    const token = randomUUID();
    if (!(await this.store.categorisation.acquire(owner, token))) return;
    let errorMessage: string | null = null;
    let retryDelay = 1800000;
    try {
      const deadline = Date.now() + 85000;
      const connected = await this.connected(owner);
      const config = await this.store.categorisation.config(owner);
      if (!this.configured || !connected || !config.categories.length) {
        for (const batch of await this.store.categorisation.batches(owner)) {
          if (Date.now() > deadline - 25000) break;
          if (!batch.providerName && batch.phase === "uncertain") {
            const found = await this.provider.find(batch.displayName);
            if (!found) continue;
            batch.providerName = found;
            batch.phase = "submitted";
            await this.store.categorisation.saveBatch(owner, batch);
          }
          if (batch.providerName) {
            if (!(await this.provider.get(batch.providerName)).done) continue;
          } else if (batch.phase !== "prepared") continue;
          await this.store.categorisation.finish(owner, batch.id);
        }
        return;
      }
      let batches = await this.store.categorisation.batches(owner);
      for (const batch of batches) {
        if (Date.now() > deadline - 25000) break;
        if (!batch.providerName) {
          if (batch.phase === "prepared") {
            await this.submit(owner, batch, config.categories);
            continue;
          }
          const found = await this.provider.find(batch.displayName);
          if (!found) {
            retryDelay = 0;
            errorMessage =
              "A Gemini submission could not be confirmed. It will be checked again; it will not be submitted twice.";
            continue;
          }
          batch.providerName = found;
          batch.phase = "submitted";
          await this.store.categorisation.saveBatch(owner, batch);
        }
        const result = await this.provider.get(batch.providerName!);
        if (!result.done) continue;
        if (batch.version === config.version && batch.generation === config.generation) {
          let index = batch.nextIndex ?? 0;
          for (; index < batch.items.length; index++) {
            if (Date.now() > deadline - 10000) break;
            const item = batch.items[index]!;
            const categoryId = result.results.get(`tx_${index}`);
            if (
              !result.failed &&
              categoryId !== undefined &&
              (categoryId === null || config.categories.some((c) => c.id === categoryId))
            )
              await this.store.categorisation.apply(owner, batch, item, categoryId);
            else if (item.attempts >= 2)
              await this.store.categorisation.apply(owner, batch, item, null, true);
            else await this.store.categorisation.retry(owner, item);
          }
          if (index < batch.items.length) {
            batch.nextIndex = index;
            await this.store.categorisation.saveBatch(owner, batch);
            continue;
          }
        }
        await this.store.categorisation.finish(owner, batch.id);
      }
      // Existing histories and explicit rebuilds are queued in bounded pages.
      const rebuild = await this.store.categorisation.rebuild(owner);
      if (
        rebuild &&
        !rebuild.done &&
        rebuild.generation === config.generation &&
        Date.now() < deadline - 25000
      ) {
        const page = await this.store.transactions.list(owner, rebuild.cursor ?? undefined, 100);
        const ids = page.rows.map((r) => `${r.accountId}#${r.id}`);
        const [classifications, identities] = await Promise.all([
          this.store.categorisation.classifications(owner, ids),
          this.store.transactions.identities(owner, ids),
        ]);
        await this.store.categorisation.rebuildPage(
          owner,
          config.generation,
          page.rows
            .filter((row) => {
              const existing = classifications.get(`${row.accountId}#${row.id}`);
              return existing?.source !== "manual" && existing?.generation !== config.generation;
            })
            .map((row) => ({
              id: `${row.accountId}#${row.id}`,
              bookingDate: row.booking_date,
              digest: identities.get(`${row.accountId}#${row.id}`)?.digest ?? "",
              attempts: 0,
            })),
          page.nextCursor,
        );
      }
      batches = await this.store.categorisation.batches(owner);
      if (batches.length >= 3 || Date.now() > deadline - 25000) return;
      const inFlight = new Set(batches.flatMap((b) => b.items.map((i) => i.id)));
      const pending = (await this.store.categorisation.pending(owner, 2000)).items
        .filter((i) => !inFlight.has(i.id))
        .slice(0, 500);
      if (!pending.length) return;
      const [rows, classifications, identities] = await Promise.all([
        this.store.transactions.readRows(owner, pending),
        this.store.categorisation.classifications(
          owner,
          pending.map((i) => i.id),
        ),
        this.store.transactions.identities(
          owner,
          pending.map((i) => i.id),
        ),
      ]);
      const items = [];
      for (const item of pending) {
        const previous = classifications.get(item.id);
        const row = rows.get(item.id);
        if (
          previous?.source === "manual" ||
          !row ||
          identities.get(item.id)?.digest !== item.digest
        ) {
          await this.store.categorisation.removePending(owner, item);
          continue;
        }
        items.push(item);
      }
      if (!items.length) return;
      const id = randomUUID();
      const batch: ClassificationBatch = {
        id,
        displayName: `wealth-${id}`,
        providerName: null,
        phase: "prepared",
        version: config.version,
        generation: config.generation,
        model: this.model,
        createdAt: new Date().toISOString(),
        items,
      };
      if (!(await this.store.categorisation.reserve(owner, batch))) return;
      await this.submit(owner, batch, config.categories, rows);
    } catch (error) {
      if (error instanceof GeminiError && error.uncertain) retryDelay = 0;
      errorMessage =
        error instanceof GeminiError
          ? error.message
          : "Categorisation could not finish. Saved categories are unchanged; the worker will retry.";
    } finally {
      await this.store.categorisation.release(owner, token, errorMessage, retryDelay);
    }
  }
  private async submit(
    owner: string,
    batch: ClassificationBatch,
    categories: PurchaseCategory[],
    suppliedRows?: Map<string, StoredEnduteTransaction>,
  ) {
    const current = await this.store.categorisation.config(owner);
    if (current.version !== batch.version || current.generation !== batch.generation) {
      await this.store.categorisation.finish(owner, batch.id);
      return;
    }
    const rows = suppliedRows ?? (await this.store.transactions.readRows(owner, batch.items));
    const identities = await this.store.transactions.identities(
      owner,
      batch.items.map((i) => i.id),
    );
    if (batch.items.some((i) => !rows.has(i.id) || identities.get(i.id)?.digest !== i.digest)) {
      await this.store.categorisation.finish(owner, batch.id);
      return;
    }
    batch.phase = "uncertain";
    await this.store.categorisation.saveBatch(owner, batch);
    try {
      batch.providerName = await this.provider.submit(
        batch.displayName,
        categories,
        batch.items.map((item, index) => ({ key: `tx_${index}`, row: rows.get(item.id)! })),
      );
      batch.phase = "submitted";
      await this.store.categorisation.saveBatch(owner, batch);
    } catch (error) {
      if (error instanceof GeminiError && !error.uncertain)
        await this.store.categorisation.finish(owner, batch.id);
      throw error;
    }
  }
}
