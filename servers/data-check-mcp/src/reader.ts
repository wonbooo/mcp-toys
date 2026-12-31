import { safe } from "mcp-toys-kit";
import { InputError } from "mcp-toys-operations";
import { z } from "zod";
export const id = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/);
type Row = Record<string, unknown>;
export class Reader {
  constructor(
    readonly pg: boolean,
    readonly tables: Record<string, string>,
    readonly run: (sql: string, params: unknown[]) => Promise<Row[]>,
    readonly schema = "public",
  ) {
    if (pg && !id.safeParse(schema).success)
      throw new InputError("DB_SCHEMA 需为合法的 PostgreSQL 模式名。");
  }
  columns(table: string) {
    if (!id.safeParse(table).success || !Object.hasOwn(this.tables, table))
      throw new InputError("表不在 DB_ALLOW 授权范围。");
    const names = this.tables[table]?.split(",").map((s) => s.trim()) ?? [];
    if (
      !names.length ||
      names.some(
        (n) =>
          !id.safeParse(n).success ||
          /token|password|passwd|secret|credential|^pwd$|api_?key/i.test(n),
      )
    )
      throw new InputError("请检查 DB_ALLOW 字段配置并移除敏感字段。");
    return names;
  }
  async describe(table: string) {
    const fields = this.columns(table);
    const [columns, indexes] = await Promise.all(
      this.pg
        ? [
            this.run(
              "SELECT a.attname AS name, pg_catalog.format_type(a.atttypid,a.atttypmod) AS type, NOT a.attnotnull AS nullable, pg_catalog.col_description(a.attrelid,a.attnum) AS comment FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname=$2 AND c.relname=$1 AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum",
              [table, this.schema],
            ),
            this.run(
              "SELECT indexname AS name,indexdef AS definition FROM pg_catalog.pg_indexes WHERE schemaname=$2 AND tablename=$1",
              [table, this.schema],
            ),
          ]
        : [
            this.run(
              "SELECT column_name AS name,column_type AS type,is_nullable AS nullable,column_comment AS comment FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? ORDER BY ordinal_position",
              [table],
            ),
            this.run(
              "SELECT index_name AS name,column_name AS field,seq_in_index AS position,non_unique AS non_unique FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? ORDER BY index_name,seq_in_index",
              [table],
            ),
          ],
    );
    return safe({
      table,
      columns: columns.filter((c) => fields.includes(String(c.name))),
      indexes,
    });
  }
  select(
    table: string,
    columns: string[],
    where: Row,
    order: string,
    limit: number,
    offset: number,
    after?: string | number,
  ) {
    const fields = this.columns(table);
    const quote = (v: string) => (this.pg ? `"${v}"` : `\`${v}\``);
    const field = (name: string) => {
      if (!fields.includes(name)) throw new InputError("字段不在授权范围。");
      return quote(name);
    };
    if (
      Object.keys(where).length > 16 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 51 ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > 500000
    )
      throw new InputError("查询参数超出上限。");
    const values: unknown[] = [];
    const tests = Object.entries(where).map(([key, v]) => {
      if (v === null) return `${field(key)} IS NULL`;
      values.push(v);
      return `${field(key)} = ${this.pg ? `$${values.length}` : "?"}`;
    });
    if (after !== undefined) {
      if (offset) throw new InputError("游标与页码不能混用。");
      values.push(after);
      tests.push(`${field(order)} > ${this.pg ? `$${values.length}` : "?"}`);
    }
    // 仅拼接经配置白名单校验并转义的标识符、整数分页，条件值全部绑定。
    const sql = `SELECT ${[...new Set(columns)].map(field).join(",")} FROM ${this.pg ? `${quote(this.schema)}.` : ""}${quote(table)}${tests.length ? ` WHERE ${tests.join(" AND ")}` : ""} ORDER BY ${field(order)} LIMIT ${limit} OFFSET ${offset}`;
    return this.run(sql, values);
  }
}
