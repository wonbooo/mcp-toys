import { extname } from "node:path";
import { parse } from "csv-parse/sync";
import { decode, type Encoding, type FileScope } from "mcp-toys-local";
import { InputError } from "mcp-toys-operations";
import { xlsx } from "./xlsx.ts";
export type Source = {
  file: string;
  sheet?: string;
  headerRow?: number;
  encoding?: Encoding;
  delimiter?: "," | ";" | "\t" | "|";
};
export type Row = { line: number; cells: string[] };
export type Table = Awaited<ReturnType<typeof load>>;
const secret = /密码|密钥|令牌|cookie|password|token|secret|authorization|api[_-]?key/i;
function delimited(bytes: Uint8Array, a: Source) {
  if (a.sheet) throw new InputError("CSV 和 TSV 没有工作表名称。");
  const text = decode(bytes, a.encoding ?? "utf-8");
  let cells = 0,
    records = 0;
  try {
    const entries: string[][] = parse(text, {
      delimiter: a.delimiter ?? (a.file.toLowerCase().endsWith(".tsv") ? "\t" : ","),
      relax_column_count: true,
      max_record_size: 512000,
      on_record: (row: string[]) => {
        cells += row.length;
        if (row.length > 256 || cells > 500000 || ++records > 100000)
          throw new InputError("表格超过 256 列、50 万单元格或 10 万记录，请先拆分。");
        return row;
      },
    });
    return {
      sheet: undefined,
      sheets: [] as string[],
      rows: entries.map((cells, i) => ({ line: i + 1, cells })),
      notes: [] as string[],
    };
  } catch (e) {
    if (e instanceof InputError) throw e;
    throw new InputError("表格解析失败，请确认编码、引号和分隔符。");
  }
}
export async function load(scope: FileScope, a: Source) {
  const { bytes, modified, grew } = await scope.read(a.file, 12 * 1024 * 1024);
  if (grew) throw new InputError("读取期间文件发生变化，请重试。");
  const { rows, sheet, sheets, notes } =
    extname(a.file).toLowerCase() === ".xlsx" ? xlsx(bytes, a.sheet) : delimited(bytes, a);
  const headerRow = a.headerRow ?? 1;
  const header = rows.find((row) => row.line === headerRow)?.cells;
  if (!header?.length) throw new InputError("没有找到表头，请指定正确的 headerRow。");
  const columns = Array.from(header, (c) => (c ?? "").trim());
  while (columns.length && !columns.at(-1)) columns.pop();
  if (
    !columns.length ||
    columns.some((h) => !h || h.length > 120) ||
    new Set(columns).size !== columns.length
  )
    throw new InputError("表头包含空列、超过 120 字的列名或重名列，请先修正。");
  const data = rows.filter((r) => r.line > headerRow && r.cells.some((s) => s.trim()));
  if (data.length > 100000 || data.length * columns.length > 2000000)
    throw new InputError("数据过多，请先拆分。");
  for (const row of data) {
    if (row.cells.slice(columns.length).some((v) => v.trim()))
      throw new InputError(`第 ${row.line} 行超出表头范围，请检查列位置。`);
  }
  const index = (field: string) => {
    const n = columns.indexOf(field);
    if (n < 0) throw new InputError(`缺少列 ${field}。请先用 sheet_inspect 检查表头。`);
    if (secret.test(field)) throw new InputError("不支持使用凭据列作为对账字段。");
    return n;
  };
  return {
    info: { file: a.file, sheet, sheets, modified, headerRow, rows: data.length, notes },
    data,
    columns,
    index,
  };
}
export function read(row: Row, i: number) {
  return (row.cells[i] ?? "").trim();
}
export function sample(value: string) {
  return value.length > 180 ? `${value.slice(0, 180)}…` : value;
}
export function inspect(table: Table, count: number, uniqueBy: string[]) {
  const profile = table.columns.map((name, i) => {
    let empty = 0;
    const unique = new Set<string>();
    for (const row of table.data) {
      const v = read(row, i);
      if (!v) empty++;
      else unique.add(v);
    }
    return { name, empty, distinct: unique.size };
  });
  const indices = uniqueBy.map(table.index);
  const keys = new Map<string, number>();
  let missing = 0;
  if (indices.length)
    for (const row of table.data) {
      const parts = indices.map((i) => read(row, i));
      if (parts.includes("")) {
        missing++;
        continue;
      }
      const key = JSON.stringify(parts);
      keys.set(key, (keys.get(key) ?? 0) + 1);
    }
  const samples = table.data.slice(0, count).map((row) => ({
    row: row.line,
    values: table.columns
      .slice(0, 40)
      .map((key, i) => (secret.test(key) ? "[已隐藏]" : sample(read(row, i)))),
  }));
  return {
    ...table.info,
    columns: profile,
    samples,
    sampleColumns: count ? table.columns.slice(0, 40) : undefined,
    keyCheck: uniqueBy.length
      ? {
          uniqueBy,
          missing,
          validKeys: keys.size,
          duplicateKeys: [...keys.values()].filter((n) => n > 1).length,
        }
      : undefined,
  };
}
