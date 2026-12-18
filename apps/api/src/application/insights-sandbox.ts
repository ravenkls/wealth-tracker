import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";

export type SandboxValue = string | number | null;
export interface SandboxTable {
  name: string;
  // What the table holds, for the model.
  description: string;
  columns: { name: string; type: "TEXT" | "INTEGER" | "REAL"; description: string }[];
  rows: SandboxValue[][];
}
export type QueryResult =
  | { columns: string[]; rows: SandboxValue[][]; truncated: boolean }
  | { error: string };

// SQLite runs synchronously and a statement inside it cannot be interrupted, so a runaway query
// would hang whatever runs it. It gets a process of its own, which can be killed. The source is
// inline so the Lambda bundle stays a single file.
const source = `
const { DatabaseSync, constants } = require("node:sqlite");
const db = new DatabaseSync(":memory:");
const quote = (name) => '"' + name.replaceAll('"', '""') + '"';
let limits = { maxRows: 200, maxText: 200 };
function load(tables) {
  for (const table of tables) {
    db.exec("CREATE TABLE " + quote(table.name) + " (" +
      table.columns.map((column) => quote(column.name) + " " + column.type).join(", ") + ")");
    if (!table.rows.length) continue;
    const insert = db.prepare("INSERT INTO " + quote(table.name) + " VALUES (" +
      table.columns.map(() => "?").join(", ") + ")");
    db.exec("BEGIN");
    for (const row of table.rows) insert.run(...row);
    db.exec("COMMIT");
  }
  // The database is the whole world: no other file may be opened or written.
  db.setAuthorizer((action) =>
    action === constants.SQLITE_ATTACH || action === constants.SQLITE_DETACH
      ? constants.SQLITE_DENY
      : constants.SQLITE_OK);
}
const clip = (value) =>
  typeof value === "string"
    ? value.length > limits.maxText ? value.slice(0, limits.maxText) + "…" : value
    : typeof value === "number" || value === null ? value
    : typeof value === "bigint" ? Number(value) : "[binary]";
function run(sql) {
  try {
    const statement = db.prepare(sql);
    statement.setReturnArrays(true);
    const columns = statement.columns().map((column) => column.name);
    const rows = [];
    let truncated = false;
    for (const row of statement.iterate()) {
      if (rows.length >= limits.maxRows) { truncated = true; break; }
      rows.push(row.map(clip));
    }
    return { columns, rows, truncated };
  } catch (error) {
    return { error: String(error && error.message || error).slice(0, 400) };
  }
}
process.on("message", (message) => {
  if (message.tables) {
    limits = message.limits;
    load(message.tables);
    process.send({ ready: true });
  } else process.send({ id: message.id, ...run(message.sql) });
});
`;

export interface SandboxLimits {
  maxRows: number;
  maxText: number;
  timeout: number;
  // Bytes of memory the query process may hold before it is stopped.
  maxMemory: number;
  startTimeout: number;
}
const defaults: SandboxLimits = {
  maxRows: 200,
  maxText: 200,
  timeout: 5000,
  maxMemory: 300 * 1024 * 1024,
  startTimeout: 20000,
};
const TOO_MUCH_MEMORY =
  "The query used too much memory and was stopped. Anything it created was discarded; the original tables are intact. Write a cheaper query.";

// SQLite allocates outside the JavaScript heap, so Node's own limit does not hold it back. Linux
// reports what the process really holds; elsewhere there is nothing to read and no check.
function residentBytes(pid: number | undefined) {
  try {
    const kilobytes = /^VmRSS:\s+(\d+) kB/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
    return kilobytes ? Number(kilobytes[1]) * 1024 : null;
  } catch {
    return null;
  }
}

// A throwaway in-memory SQLite database holding one user's data, queried with arbitrary SQL.
export class SqlSandbox {
  private child: ChildProcess | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private next = 0;
  private readonly limits: SandboxLimits;
  constructor(
    private readonly tables: readonly SandboxTable[],
    limits: Partial<SandboxLimits> = {},
  ) {
    this.limits = { ...defaults, ...limits };
  }
  private start() {
    return new Promise<ChildProcess>((resolve, reject) => {
      // Only what Node needs to start is inherited: the queries have no use for the server's
      // credentials.
      const { PATH, LD_LIBRARY_PATH } = process.env;
      const child = spawn(process.execPath, ["--max-old-space-size=256", "-e", source], {
        env: { ...(PATH ? { PATH } : {}), ...(LD_LIBRARY_PATH ? { LD_LIBRARY_PATH } : {}) },
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        serialization: "advanced",
      });
      child.unref();
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("The query sandbox did not start in time."));
      }, this.limits.startTimeout);
      child.once("message", () => {
        clearTimeout(timer);
        resolve(child);
      });
      // Stays attached: a write to a process that was just stopped reports its failure here, and
      // an error nobody listens for would bring the whole server down.
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("exit", () => {
        clearTimeout(timer);
        if (this.child === child) this.child = null;
        reject(new Error("The query sandbox could not start."));
      });
      child.send({
        tables: this.tables,
        limits: { maxRows: this.limits.maxRows, maxText: this.limits.maxText },
      });
    });
  }
  // Loads the tables now rather than with the first query.
  ready(): Promise<void> {
    const result = this.queue.then(async () => {
      this.child ??= await this.start();
    });
    this.queue = result.catch(() => undefined);
    return result;
  }
  // One statement at a time; a statement that overruns is stopped and the database rebuilt.
  query(sql: string): Promise<QueryResult> {
    const result = this.queue.then(() => this.execute(sql));
    this.queue = result.catch(() => undefined);
    return result;
  }
  private async execute(sql: string): Promise<QueryResult> {
    const child = (this.child ??= await this.start());
    const id = this.next++;
    return new Promise<QueryResult>((resolve) => {
      const stop = (error: string) => {
        cleanup();
        this.child = null;
        child.kill("SIGKILL");
        resolve({ error });
      };
      const timer = setTimeout(
        () =>
          stop(
            `The query ran for more than ${this.limits.timeout / 1000} seconds and was stopped. Anything it created was discarded; the original tables are intact. Write a cheaper query.`,
          ),
        this.limits.timeout,
      );
      const onMessage = (message: { id: number } & QueryResult) => {
        if (message.id !== id) return;
        cleanup();
        const { id: _id, ...rest } = message;
        resolve(rest as QueryResult);
      };
      const watch = setInterval(() => {
        if ((residentBytes(child.pid) ?? 0) > this.limits.maxMemory) stop(TOO_MUCH_MEMORY);
      }, 50);
      // Running out of JavaScript memory ends the process too.
      const onExit = () => stop(TOO_MUCH_MEMORY);
      const cleanup = () => {
        clearTimeout(timer);
        clearInterval(watch);
        child.off("message", onMessage);
        child.off("exit", onExit);
      };
      child.on("message", onMessage);
      child.on("exit", onExit);
      child.send({ id, sql });
    });
  }
  async close() {
    await this.queue;
    this.kill();
  }
  // Stops whatever is running without waiting for it.
  kill() {
    this.child?.kill("SIGKILL");
    this.child = null;
  }
}

// The schema as the model reads it.
export function describeTables(tables: readonly SandboxTable[]) {
  return tables
    .map(
      (table) =>
        `${table.name} (${table.rows.length} rows): ${table.description}\n${table.columns
          .map((column) => `  ${column.name} ${column.type}: ${column.description}`)
          .join("\n")}`,
    )
    .join("\n\n");
}
