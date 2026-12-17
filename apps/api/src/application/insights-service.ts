import { randomUUID } from "node:crypto";
import { formatMonth, type Month } from "@wealth/domain";
import { GeminiError } from "../integrations/gemini";
import type { AgentModel } from "../integrations/gemini-chat";
import type { Records } from "../storage/records";
import { ConflictError } from "../storage/errors";
import type { CategorisationService } from "./categorisation";
import { InsightsError, writeInsights, type GeneratedInsight } from "./insights-agent";
import { buildInsightsData } from "./insights-data";
import { describeTables, SqlSandbox } from "./insights-sandbox";
import type { LedgerEntry } from "./ledger";
import { currentMonth, InputError } from "./snapshot-service";
import type { WealthService } from "./wealth-service";

export type InsightsReason = "snapshot" | "manual";
export interface StoredInsights {
  // The last finished generation. It stays up while a new one is written.
  result: {
    generatedAt: string;
    month: Month;
    model: string;
    insights: GeneratedInsight[];
    usage: { input: number; output: number; queries: number };
  } | null;
  // What earlier generations said, newest first, so the next does not repeat them.
  earlier: { title: string; detail: string }[];
  run: { token: string; reason: InsightsReason; requestedAt: string; startedAt?: string } | null;
  error: string | null;
}
const empty: StoredInsights = { result: null, earlier: [], run: null, error: null };
// The worker is given five minutes; after six, a generation that has not reported back is lost.
const STALLED = 360000;
const RUN_BUDGET = 240000;
const READ_BUDGET = 45000;
const MAX_PAGES = 40;
const EARLIER = 14;

export class InsightsService {
  constructor(
    private readonly records: Pick<Records<StoredInsights>, "get" | "save">,
    private readonly wealth: Pick<WealthService, "bootstrap">,
    private readonly categorisation: Pick<CategorisationService, "ledger" | "status">,
    private readonly model: AgentModel,
    private readonly configured: boolean,
    // Hands the generation to something that may run for minutes.
    private readonly start: (owner: string) => Promise<void>,
    private readonly now: () => Date = () => new Date(),
  ) {}
  private present(data: StoredInsights) {
    const stalled = !!data.run && this.now().getTime() - Date.parse(data.run.requestedAt) > STALLED;
    return {
      configured: this.configured,
      status: data.run && !stalled ? ("generating" as const) : ("idle" as const),
      insights: data.result?.insights ?? null,
      generatedAt: data.result?.generatedAt ?? null,
      month: data.result?.month ?? null,
      model: data.result?.model ?? null,
      usage: data.result?.usage ?? null,
      error: stalled ? "The last generation did not finish. Try again." : data.error,
    };
  }
  async get(owner: string) {
    return this.present((await this.records.get(owner, "current"))?.data ?? empty);
  }
  async request(owner: string, reason: InsightsReason) {
    if (!this.configured) throw new InputError("Gemini is not set up on the server.");
    const record = await this.records.get(owner, "current");
    const data = record?.data ?? empty;
    if (this.present(data).status === "generating") return this.present(data);
    const run = { token: randomUUID(), reason, requestedAt: this.now().toISOString() };
    let version: number;
    try {
      version = (
        await this.records.save(
          owner,
          "current",
          { ...data, run, error: null },
          record?.version ?? 0,
        )
      ).version;
    } catch (error) {
      // Someone else asked at the same moment; theirs is the generation under way.
      if (error instanceof ConflictError) return this.get(owner);
      throw error;
    }
    try {
      await this.start(owner);
    } catch {
      const failed = { ...data, run: null, error: "Insights could not be started. Try again." };
      await this.records.save(owner, "current", failed, version).catch(() => undefined);
      return this.present(failed);
    }
    return this.present({ ...data, run, error: null });
  }
  // Runs the requested generation. Safe to deliver twice: the second finds it claimed.
  async run(owner: string) {
    const record = await this.records.get(owner, "current");
    if (!record?.data.run || record.data.run.startedAt) return;
    const started = this.now();
    const run = { ...record.data.run, startedAt: started.toISOString() };
    let version: number;
    try {
      version = (await this.records.save(owner, "current", { ...record.data, run }, record.version))
        .version;
    } catch (error) {
      if (error instanceof ConflictError) return;
      throw error;
    }
    let data: StoredInsights;
    try {
      const month = currentMonth(started);
      const outcome = await this.generate(owner, started, record.data.earlier, month);
      data = {
        result: {
          generatedAt: this.now().toISOString(),
          month,
          model: this.model.model,
          insights: outcome.insights,
          usage: { ...outcome.usage, queries: outcome.queries },
        },
        earlier: [
          ...outcome.insights.map(({ title, detail }) => ({ title, detail })),
          ...record.data.earlier,
        ].slice(0, EARLIER),
        run: null,
        error: null,
      };
    } catch (error) {
      if (!(error instanceof GeminiError || error instanceof InsightsError))
        console.error("Insights generation failed", {
          name: error instanceof Error ? error.name : "unknown",
          message: error instanceof Error ? error.message.slice(0, 200) : "",
        });
      data = {
        ...record.data,
        run: null,
        error:
          error instanceof GeminiError || error instanceof InsightsError
            ? error.message
            : "Insights could not be generated. Try again.",
      };
    }
    try {
      await this.records.save(owner, "current", data, version);
    } catch (error) {
      // A newer request took over after this one stalled; its result is the one to keep.
      if (!(error instanceof ConflictError)) throw error;
    }
  }
  private async transactions(owner: string, today: string, deadline: number) {
    const entries: LedgerEntry[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      let result: Awaited<ReturnType<CategorisationService["ledger"]>>;
      try {
        result = await this.categorisation.ledger(owner, { from: "1900-01-01", to: today }, cursor);
      } catch (error) {
        // Without a connected bank there is nothing to read; balances still tell a story.
        if (error instanceof InputError && !page) return null;
        throw error;
      }
      entries.push(...result.entries);
      if (!result.nextCursor) return { entries, complete: true };
      cursor = result.nextCursor;
      // Pages run newest first, so stopping early drops the oldest history.
      if (this.now().getTime() > deadline) break;
    }
    return { entries, complete: false };
  }
  private async generate(
    owner: string,
    started: Date,
    earlier: StoredInsights["earlier"],
    month: Month,
  ) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(started);
    const [source, ledger] = await Promise.all([
      this.wealth.bootstrap(owner),
      this.transactions(owner, today, started.getTime() + READ_BUDGET),
    ]);
    if (!source.snapshots.length && !ledger?.entries.length)
      throw new InsightsError("Record a snapshot or import transactions to get insights.");
    const categories = ledger ? (await this.categorisation.status(owner)).categories : [];
    const { tables, facts } = buildInsightsData({
      source,
      entries: ledger?.entries ?? null,
      entriesComplete: ledger?.complete ?? true,
      categories,
      today,
    });
    const sandbox = new SqlSandbox(tables);
    try {
      return await writeInsights({
        model: this.model,
        sandbox,
        today,
        visibleFor: formatMonth(month),
        schema: describeTables(tables),
        facts,
        earlier,
        deadline: started.getTime() + RUN_BUDGET,
        now: () => this.now().getTime(),
      });
    } finally {
      await sandbox.close();
    }
  }
}
