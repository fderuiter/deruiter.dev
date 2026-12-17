import { fileURLToPath } from "node:url";
import { connectionConfig, type SqlClient } from "./dsql-load";

/**
 * Records CI and release runs in the warehouse Neon database under
 * `"platform_meta"."run_ledger"` (#3209).
 *
 * Connects only with `WAREHOUSE_DATABASE_URL` via `connectionConfig("postgres")`
 * from `scripts/dsql-load.ts`. Never reads `DATABASE_URL` or `PG*` variables,
 * keeping the site's application database isolated from warehouse metadata.
 *
 * Node-only CLI and module for CI and release workflows; never imported from
 * browsing routes.
 */

export const RUN_LEDGER_TABLE = '"platform_meta"."run_ledger"';

/** Statements that make sure the run-ledger table exists, one per transaction. */
export const RUN_LEDGER_DDL: readonly string[] = [
  'CREATE SCHEMA IF NOT EXISTS "platform_meta"',
  `CREATE TABLE IF NOT EXISTS ${RUN_LEDGER_TABLE} (` +
    "run_id TEXT PRIMARY KEY, " +
    "kind TEXT NOT NULL, " +
    "started_at TIMESTAMPTZ NOT NULL, " +
    "finished_at TIMESTAMPTZ NOT NULL, " +
    "status TEXT NOT NULL)",
];

/** One CI or release run recorded in `platform_meta.run_ledger`. */
export interface RunLedgerEntry {
  readonly runId: string;
  readonly kind: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly status: string;
}

const REQUIRED_FIELDS: ReadonlyArray<readonly [keyof RunLedgerEntry, string]> =
  [
    ["runId", "run_id"],
    ["kind", "kind"],
    ["startedAt", "started_at"],
    ["finishedAt", "finished_at"],
    ["status", "status"],
  ];

/**
 * Ensures the `platform_meta.run_ledger` schema and table exist, then inserts
 * one parameterized row for a CI or release run.
 *
 * @param client - A connected SQL client (or mock in tests).
 * @param entry - Run metadata to record.
 * @returns The recorded entry.
 */
export async function recordRunLedgerEntry(
  client: SqlClient,
  entry: RunLedgerEntry
): Promise<RunLedgerEntry> {
  for (const [key, column] of REQUIRED_FIELDS) {
    if (entry[key].trim().length === 0) {
      throw new Error(
        `Run ledger field "${column}" must be a non-empty string.`
      );
    }
  }

  for (const statement of RUN_LEDGER_DDL) {
    await client.query(statement);
  }

  await client.query(
    `INSERT INTO ${RUN_LEDGER_TABLE} ` +
      "(run_id, kind, started_at, finished_at, status) " +
      "VALUES ($1, $2, $3, $4, $5)",
    [entry.runId, entry.kind, entry.startedAt, entry.finishedAt, entry.status]
  );

  return entry;
}

/**
 * Resolves Neon warehouse connection settings using `WAREHOUSE_DATABASE_URL`
 * only, never reading `DATABASE_URL` or `PG*` environment variables.
 */
export function runLedgerConnectionConfig(
  env: Readonly<Record<string, string | undefined>>
):
  | { readonly ok: true; readonly config: Record<string, unknown> }
  | { readonly ok: false; readonly error: string } {
  const warehouseUrl = env.WAREHOUSE_DATABASE_URL?.trim();
  return connectionConfig("postgres", {
    WAREHOUSE_DATABASE_URL: warehouseUrl || undefined,
  });
}

/** Parses CLI flags for recording one run-ledger row. */
export function parseRunLedgerArgs(
  args: readonly string[]
):
  | { readonly ok: true; readonly entry: RunLedgerEntry }
  | { readonly ok: false; readonly error: string } {
  const option = (name: string): string | undefined => {
    const index = args.indexOf(name);
    if (index < 0) return undefined;
    const value = args[index + 1];
    if (!value || value.startsWith("--")) return undefined;
    return value;
  };

  const runId = option("--run-id");
  const kind = option("--kind");
  const startedAt = option("--started-at");
  const finishedAt = option("--finished-at");
  const status = option("--status");

  const missing: string[] = [];
  if (!runId) missing.push("--run-id");
  if (!kind) missing.push("--kind");
  if (!startedAt) missing.push("--started-at");
  if (!finishedAt) missing.push("--finished-at");
  if (!status) missing.push("--status");

  if (missing.length > 0) {
    return {
      ok: false,
      error: `Missing required run-ledger CLI options: ${missing.join(", ")}.`,
    };
  }

  return {
    ok: true,
    entry: {
      runId: runId!,
      kind: kind!,
      startedAt: startedAt!,
      finishedAt: finishedAt!,
      status: status!,
    },
  };
}

async function main(args: string[]): Promise<number> {
  const parsed = parseRunLedgerArgs(args);
  if (!parsed.ok) {
    console.error(parsed.error);
    return 2;
  }

  const connection = runLedgerConnectionConfig(process.env);
  if (!connection.ok) {
    console.error(connection.error);
    return 2;
  }

  const { Client } = await import("pg");
  const client = new Client(connection.config);
  await client.connect();
  try {
    await recordRunLedgerEntry(client as unknown as SqlClient, parsed.entry);
    return 0;
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
