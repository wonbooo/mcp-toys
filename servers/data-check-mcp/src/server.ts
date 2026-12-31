import { bounded, db } from "./connection";
import { id, Reader } from "./reader";

export { Reader };

import { comparison, configured, differences, paging, server, tool } from "mcp-toys-kit";
import { InputError } from "mcp-toys-operations";
import { z } from "zod";

const query = {
  table: id,
  columns: z.array(id).min(1).max(24),
  where: z
    .record(id, z.union([z.string().max(1024), z.number(), z.boolean(), z.null()]))
    .default({}),
};
type Row = Record<string, unknown>;
export function createServer() {
  const mcp = server("data-check-mcp");
  tool(
    mcp,
    "db_tables",
    "列出允许的表和字段。可选连接检查仅执行 SELECT 1。",
    { checkConnection: z.boolean().default(false) },
    async (a) => {
      const tables = configured("DB_ALLOW");
      const r = new Reader(false, tables, async () => []);
      const probe = a.checkConnection
        ? await db(async (reader) => {
            await reader.run("SELECT 1", []);
            return { connected: true };
          })
        : {};
      return {
        ...probe,
        items: Object.keys(tables).map((table) => ({ table, columns: r.columns(table) })),
      };
    },
  );
  tool(
    mcp,
    "db_structure",
    "查看表的授权列、字段注释和索引。",
    { table: id },
    ({ table }) => db((r) => r.describe(table)),
    "remote",
  );
  tool(
    mcp,
    "db_select",
    "受控等值查询。条件按 AND 组合，建议用唯一键排序。",
    {
      ...query,
      ...paging,
      orderBy: id,
      cursor: z.boolean().default(false),
      after: z.union([z.string().max(1024), z.number()]).optional(),
    },
    (a) =>
      db(async (r) => {
        const cursor = a.cursor || a.after !== undefined;
        if (cursor && (!a.columns.includes(a.orderBy) || a.page !== 1))
          throw new InputError("游标模式要求选择唯一、非空排序字段并省略 page。");
        const rows = await r.select(
          a.table,
          a.columns,
          a.where,
          a.orderBy,
          a.limit + 1,
          (a.page - 1) * a.limit,
          a.after,
        );
        const last = rows[a.limit - 1]?.[a.orderBy];
        if (
          cursor &&
          rows.some(
            (row, i) =>
              !["string", "bigint", "number"].includes(typeof row[a.orderBy]) ||
              (i > 0 && row[a.orderBy] === rows[i - 1]?.[a.orderBy]),
          )
        )
          throw new InputError("游标要求唯一的非空数字或文本排序值。");
        const nextCursor = cursor && rows.length > a.limit ? String(last) : undefined;
        if (
          nextCursor &&
          (nextCursor.length > 1024 ||
            JSON.stringify(bounded([{ [a.orderBy]: nextCursor }]).items) !==
              JSON.stringify([{ [a.orderBy]: nextCursor }]))
        )
          throw new InputError("排序字段不适合用作游标。");
        return {
          nextCursor,
          ...bounded(rows.slice(0, a.limit)),
          page: a.page,
          hasMore: rows.length > a.limit,
          nextPage: !cursor && rows.length > a.limit ? a.page + 1 : undefined,
        };
      }),
    "remote",
  );
  tool(
    mcp,
    "db_compare",
    "按同一业务键核对两表的指定列。缺行、重复键会单独报告。",
    {
      ...comparison,
      ...query,
      otherTable: id,
      key: id,
      value: z.union([z.string().max(256), z.number()]),
    },
    (a) =>
      db(async (r) => {
        const read = (table: string) =>
          r.select(table, a.columns, { ...a.where, [a.key]: a.value }, a.key, 2, 0);
        const left = await read(a.table),
          right = await read(a.otherTable);
        const state = (rows: Row[]) =>
          rows.length > 1 ? "duplicate" : rows.length ? "unique" : "missing";
        if (left.length !== 1 || right.length !== 1)
          return { equal: false, left: state(left), right: state(right) };
        return differences(left[0], right[0], 80, a);
      }, true),
    "remote",
  );
  return mcp;
}
