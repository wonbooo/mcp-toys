import { SQL } from "bun";
import { configured, requestSignal, required, safe } from "mcp-toys-kit";
import { InputError } from "mcp-toys-operations";
import { Reader } from "./reader";

let pool: { url: string; client: SQL } | undefined;
export async function snapshot<T>(
  pg: boolean,
  run: (stmt: string) => Promise<unknown>,
  fn: () => Promise<T>,
) {
  if (!pg) await run("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  await run(
    pg
      ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
      : "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY",
  );
  try {
    return await fn();
  } finally {
    await run("ROLLBACK");
  }
}
export async function db<T>(fn: (reader: Reader) => Promise<T>, consistent = false) {
  const start = performance.now();
  const url = required("DB_URL");
  if (!/^(mysql|postgres|postgresql):\/\//.test(url))
    throw new InputError("只支持 MySQL 或 PostgreSQL。");
  const tables = configured("DB_ALLOW");
  const pg = !url.startsWith("mysql:");
  if (pool?.url !== url) {
    const old = pool;
    pool = {
      url,
      client: new SQL(url, {
        max: 4,
        connectionTimeout: 5,
        idleTimeout: 20,
        prepare: !pg,
        bigint: true,
      }),
    };
    if (old) await old.client.close({ timeout: 2 });
  }
  const signal = requestSignal(12000);
  const conn = await pool.client.reserve({ signal });
  try {
    const reader = new Reader(
      pg,
      tables,
      async (sql, values) => {
        signal.throwIfAborted();
        const query = conn.unsafe<Record<string, unknown>[]>(sql, values);
        const cancel = () => query.cancel();
        signal.addEventListener("abort", cancel, { once: true });
        try {
          return await query;
        } finally {
          signal.removeEventListener("abort", cancel);
        }
      },
      process.env.DB_SCHEMA ?? "public",
    );
    const data = consistent
      ? await snapshot(
          pg,
          async (sql) => await conn.unsafe(sql),
          () => fn(reader),
        )
      : await fn(reader);
    signal.throwIfAborted();
    return {
      ...data,
      snapshot: consistent ? "repeatable-read" : undefined,
      elapsedMs: Math.round(performance.now() - start),
    };
  } finally {
    await conn.release();
  }
}
export function bounded(rows: Record<string, unknown>[]) {
  let remaining = 220000,
    partial = false;
  const items = rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([k, v]) => {
        const n =
          v instanceof Uint8Array
            ? v.length
            : Buffer.byteLength(
                JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x)) ?? "",
              );
        if (n > 16384 || n > remaining) {
          partial = true;
          return [k, { omitted: true, bytes: n }];
        }
        remaining -= n;
        return [k, v];
      }),
    ),
  );
  return { items: safe(items), partial };
}
