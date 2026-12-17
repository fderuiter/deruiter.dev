// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { WarehouseValue } from "@/lib/clinical-platform";
import type { SqlClient } from "../scripts/dsql-load";
import {
  RUN_LEDGER_DDL,
  RUN_LEDGER_TABLE,
  parseRunLedgerArgs,
  recordRunLedgerEntry,
  runLedgerConnectionConfig,
  type RunLedgerEntry,
} from "../scripts/run-ledger";

/** PostgreSQL's text output for a parameter value. */
const asText = (value: WarehouseValue): string | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
};

/**
 * Stands in for PostgreSQL/Neon: captures executed statements and stores rows
 * inserted into `"platform_meta"."run_ledger"`.
 */
class FakeRunLedgerSql implements SqlClient {
  readonly statements: string[] = [];
  readonly valuesByCall: WarehouseValue[][] = [];
  readonly ledgerRows: Record<string, string | null>[] = [];

  async query(text: string, values: readonly WarehouseValue[] = []) {
    this.statements.push(text);
    this.valuesByCall.push([...values]);

    const insert = text.match(/^INSERT INTO ("[^"]+"\."[^"]+") \(([^)]+)\)/);
    if (insert && insert[1] === RUN_LEDGER_TABLE) {
      const columns = insert[2].split(", ").map((c) => c.trim());
      for (let i = 0; i < values.length; i += columns.length) {
        this.ledgerRows.push(
          Object.fromEntries(
            columns.map((column, j) => [column, asText(values[i + j] ?? null)])
          )
        );
      }
    }

    return { rows: [] };
  }
}

const sampleEntry: RunLedgerEntry = {
  runId: "gh-run-123456789",
  kind: "warehouse-load",
  startedAt: "2026-11-11T15:00:00.000Z",
  finishedAt: "2026-11-11T15:02:30.000Z",
  status: "passed",
};

describe("recordRunLedgerEntry", () => {
  it("executes RUN_LEDGER_DDL one statement per call and inserts one parameterized row", async () => {
    const fake = new FakeRunLedgerSql();
    const recorded = await recordRunLedgerEntry(fake, sampleEntry);

    expect(recorded).toEqual(sampleEntry);
    expect(fake.statements.slice(0, RUN_LEDGER_DDL.length)).toEqual(
      RUN_LEDGER_DDL
    );
    expect(fake.statements).toHaveLength(RUN_LEDGER_DDL.length + 1);

    for (const statement of fake.statements) {
      expect(statement.trim().replace(/;$/, "")).not.toContain(";");
    }

    expect(RUN_LEDGER_DDL[0]).toBe(
      'CREATE SCHEMA IF NOT EXISTS "platform_meta"'
    );
    expect(RUN_LEDGER_DDL[1]).toContain(
      `CREATE TABLE IF NOT EXISTS ${RUN_LEDGER_TABLE}`
    );
    expect(RUN_LEDGER_DDL[1]).toContain("run_id TEXT PRIMARY KEY");
    expect(RUN_LEDGER_DDL[1]).toContain("kind TEXT NOT NULL");
    expect(RUN_LEDGER_DDL[1]).toContain("started_at TIMESTAMPTZ NOT NULL");
    expect(RUN_LEDGER_DDL[1]).toContain("finished_at TIMESTAMPTZ NOT NULL");
    expect(RUN_LEDGER_DDL[1]).toContain("status TEXT NOT NULL");

    expect(fake.statements.at(-1)).toBe(
      `INSERT INTO ${RUN_LEDGER_TABLE} ` +
        "(run_id, kind, started_at, finished_at, status) " +
        "VALUES ($1, $2, $3, $4, $5)"
    );
    expect(fake.valuesByCall.at(-1)).toEqual([
      sampleEntry.runId,
      sampleEntry.kind,
      sampleEntry.startedAt,
      sampleEntry.finishedAt,
      sampleEntry.status,
    ]);

    expect(fake.ledgerRows).toEqual([
      {
        run_id: sampleEntry.runId,
        kind: sampleEntry.kind,
        started_at: sampleEntry.startedAt,
        finished_at: sampleEntry.finishedAt,
        status: sampleEntry.status,
      },
    ]);
  });

  it("rejects blank fields before issuing any SQL statements", async () => {
    const fake = new FakeRunLedgerSql();

    await expect(
      recordRunLedgerEntry(fake, { ...sampleEntry, runId: "   " })
    ).rejects.toThrow('Run ledger field "run_id" must be a non-empty string.');

    expect(fake.statements).toHaveLength(0);
    expect(fake.ledgerRows).toHaveLength(0);
  });
});

describe("runLedgerConnectionConfig", () => {
  it("connects only with WAREHOUSE_DATABASE_URL and never falls back to DATABASE_URL or PG* vars", () => {
    expect(
      runLedgerConnectionConfig({
        DATABASE_URL: "site-database-url",
        PGHOST: "site-host",
        PGUSER: "site-user",
        PGPASSWORD: "site-password",
        PGDATABASE: "site-db",
      }).ok
    ).toBe(false);

    expect(
      runLedgerConnectionConfig({
        WAREHOUSE_DATABASE_URL: "   ",
        DATABASE_URL: "site-database-url",
      }).ok
    ).toBe(false);

    const warehouseUrl = "warehouse-database-url";
    const connection = runLedgerConnectionConfig({
      WAREHOUSE_DATABASE_URL: warehouseUrl,
      DATABASE_URL: "site-database-url",
    });

    expect(connection.ok).toBe(true);
    if (connection.ok) {
      expect(connection.config.connectionString).toBe(warehouseUrl);
      expect(connection.config.ssl).toEqual({ rejectUnauthorized: true });
    }
  });
});

describe("parseRunLedgerArgs", () => {
  it("parses valid CLI arguments into a RunLedgerEntry", () => {
    const parsed = parseRunLedgerArgs([
      "--run-id",
      sampleEntry.runId,
      "--kind",
      sampleEntry.kind,
      "--started-at",
      sampleEntry.startedAt,
      "--finished-at",
      sampleEntry.finishedAt,
      "--status",
      sampleEntry.status,
    ]);

    expect(parsed).toEqual({ ok: true, entry: sampleEntry });
  });

  it("reports missing required CLI flags", () => {
    const parsed = parseRunLedgerArgs(["--run-id", "run-1", "--kind"]);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toContain("--kind");
      expect(parsed.error).toContain("--started-at");
      expect(parsed.error).toContain("--finished-at");
      expect(parsed.error).toContain("--status");
    }
  });
});
