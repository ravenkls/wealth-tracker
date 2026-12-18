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
  run: {
    token: string;
    reason: InsightsReason;
    requestedAt: string;
    startedAt?: string;
    // What the worker was last doing, so a generation that stops can say where.
    stage?: string;
  } | null;
  error: string | null;
}
const empty: StoredInsights = { result: null, earlier: [], run: null, error: null };
// The worker is given ten minutes; after eleven, a generation that has not reported back is lost.
const STALLED = 660000;
const RUN_BUDGET = 480000;
// Past this the worker gives up and says so, rather than be cut off by its ten-minute limit.
const HARD_LIMIT = 560000;
// A claimed generation delivered again this long after it began was not a duplicate: the platform
// only redelivers once the first attempt has failed.
const REDELIVERED = 45000;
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
      progress: data.run && !stalled ? (data.run.stage ?? null) : null,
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
    const pending = record?.data.run;
    if (!record || !pending) return;
    const started = this.now();
    if (pending.startedAt) {
      if (started.getTime() - Date.parse(pending.startedAt) < REDELIVERED) return;
      // The worker that claimed it died without a word: out of memory, or an error nothing caught.
      console.error("Insights generation was redelivered", { stage: pending.stage ?? "starting" });
      await this.records
        .save(
          owner,
          "current",
          {
            ...record.data,
            run: null,
            error: `Insights stopped unexpectedly while ${pending.stage ?? "starting"}. Try again.`,
          },
          record.version,
        )
        .catch(() => undefined);
      return;
    }
    let run = { ...pending, startedAt: started.toISOString(), stage: "reading your data" };
    let version: number;
    try {
      version = (await this.records.save(owner, "current", { ...record.data, run }, record.version))
        .version;
    } catch (error) {
      if (error instanceof ConflictError) return;
      throw error;
    }
    // Progress is written behind the work, one save at a time, and never holds it up.
    let settled = false;
    let writing: Promise<void> = Promise.resolve();
    const progress = (stage: string) => {
      run = { ...run, stage };
      const next = run;
      writing = writing.then(async () => {
        if (settled || next !== run) return;
        try {
          version = (
            await this.records.save(owner, "current", { ...record.data, run: next }, version)
          ).version;
        } catch {
          // The dashboard shows an older stage; the generation itself is unaffected.
        }
      });
    };
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let data: StoredInsights;
    const month = currentMonth(started);
    // A set written again in the same month replaces the one before it. Only what earlier months
    // said is off limits, or each regeneration would be pushed on to lesser findings.
    const replaced = record.data.result?.month === month ? record.data.result.insights : [];
    const earlier = record.data.earlier.filter(
      (said) =>
        !replaced.some((insight) => insight.title === said.title && insight.detail === said.detail),
    );
    try {
      const generation = this.generate(owner, started, earlier, month, progress, abort.signal);
      // If the limit wins, whatever the generation does afterwards is nobody's concern.
      generation.catch(() => undefined);
      const outcome = await Promise.race([
        generation,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(new InsightsError(`Insights ran out of time while ${run.stage}. Try again.`)),
            HARD_LIMIT,
          );
        }),
      ]);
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
          ...earlier,
        ].slice(0, EARLIER),
        run: null,
        error: null,
      };
    } catch (error) {
      const expected = error instanceof GeminiError || error instanceof InsightsError;
      if (!expected)
        console.error("Insights generation failed", {
          stage: run.stage,
          name: error instanceof Error ? error.name : "unknown",
          message: error instanceof Error ? error.message.slice(0, 200) : "",
        });
      data = {
        ...record.data,
        run: null,
        error: expected
          ? error.message
          : `Insights could not be generated: something failed while ${run.stage}. Try again.`,
      };
    } finally {
      clearTimeout(timer);
      abort.abort();
      settled = true;
    }
    await writing;
    try {
      try {
        await this.records.save(owner, "current", data, version);
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
        // Either a progress save landed without reporting back, and the generation is still this
        // one, or a newer request took over after this one stalled and its result is the one to
        // keep.
        const latest = await this.records.get(owner, "current");
        if (latest?.data.run?.token !== run.token) return;
        await this.records.save(owner, "current", data, latest.version);
      }
    } catch (error) {
      if (error instanceof ConflictError) return;
      console.error("Insights could not be saved", {
        name: error instanceof Error ? error.name : "unknown",
        message: error instanceof Error ? error.message.slice(0, 200) : "",
      });
      // Whatever was wrong with the result, the dashboard must not be left waiting.
      const latest = await this.records.get(owner, "current").catch(() => null);
      if (latest?.data.run?.token !== run.token) return;
      await this.records
        .save(
          owner,
          "current",
          { ...record.data, run: null, error: "The insights could not be saved. Try again." },
          latest.version,
        )
        .catch(() => undefined);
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
    progress: (stage: string) => void,
    signal: AbortSignal,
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
    const stop = () => sandbox.kill();
    signal.addEventListener("abort", stop);
    try {
      if (signal.aborted) throw new InsightsError("Insights ran out of time. Try again.");
      progress("loading your data for Gemini");
      await sandbox.ready();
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
        progress,
      });
    } finally {
      signal.removeEventListener("abort", stop);
      sandbox.kill();
    }
  }
}
