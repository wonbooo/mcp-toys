import { InputError, pageOf } from "mcp-toys-operations";
import { type Row, read, sample, type Table } from "./table.ts";

type Pair = { left: string; right?: string };
type Field = Pair & { mode?: "text" | "decimal"; tolerance?: string };
type Kind =
  | "left_only"
  | "right_only"
  | "different"
  | "duplicate"
  | "invalid_key"
  | "invalid_number";
type Group = { key: string[]; rows: Row[] };
type Page = { page: number; limit: number };

// 用十进制定点数计算，禁止把空值/异常格式当作 0，输出字符串保留精度。
export function decimal(raw: string): bigint | undefined {
  if (!raw || raw.length > 96) return;
  const m = /^([+-]?)(\d{1,48}|\d{1,3}(?:,\d{3}){1,15})(?:\.(\d+))?(?:[eE]([+-]?\d{1,2}))?$/.exec(
    raw,
  );
  if (!m?.[2]) return;
  const fraction = m[3] ?? "";
  let digits = m[2].replaceAll(",", "") + fraction;
  const places = 18 + Number(m[4] ?? 0) - fraction.length;
  if (places < 0) {
    if (!/^0*$/.test(digits.slice(places))) return;
    digits = digits.slice(0, places) || "0";
  }
  return BigInt(digits) * 10n ** BigInt(Math.max(0, places)) * (m[1] === "-" ? -1n : 1n);
}
export function display(value: bigint) {
  const digits = (value < 0n ? -value : value).toString().padStart(19, "0");
  const fraction = digits.slice(-18).replace(/0+$/, "");
  return (value < 0n ? "-" : "") + digits.slice(0, -18) + (fraction ? `.${fraction}` : "");
}
function group(table: Table, names: string[]) {
  const cols = names.map(table.index);
  const groups = new Map<string, Group>();
  const missing: Row[] = [];
  for (const row of table.data) {
    const parts = cols.map((c) => read(row, c));
    if (parts.includes("")) {
      missing.push(row);
      continue;
    }
    const key = JSON.stringify(parts);
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { key: parts, rows: [row] });
  }
  return { groups, missing };
}
function sum(rows: Row[], column: number) {
  let value = 0n;
  const invalid: number[] = [];
  for (const row of rows) {
    const n = decimal(read(row, column));
    if (n === undefined) invalid.push(row.line);
    else value += n;
  }
  return invalid.length ? { value: undefined, invalid } : { value, invalid };
}
function lines(rows: Row[]) {
  return rows.slice(0, 12).map((r) => r.line);
}
export function totals(table: Table, a: Page & { groupBy: string[]; columns: string[] }) {
  const indexes = a.columns.map(table.index);
  const data = group(table, a.groupBy);
  let invalidGroups = 0;
  const rows = Array.from(data.groups.values(), (g) => {
    const sums = indexes.map((i) => sum(g.rows, i));
    if (sums.some((s) => s.invalid.length)) invalidGroups++;
    return {
      key: g.key.map(sample),
      rows: g.rows.length,
      totals: sums.map((s, i) => ({
        column: a.columns[i],
        value: s.value === undefined ? null : display(s.value),
        invalid: s.invalid.length,
        invalidRows: s.invalid.slice(0, 10),
      })),
    };
  });
  return {
    source: table.info,
    groupBy: a.groupBy,
    invalidGroups,
    invalidKeys: data.missing.length,
    invalidKeyRows: lines(data.missing),
    partial: invalidGroups > 0 || !!data.missing.length,
    ...pageOf(rows, a.page, a.limit),
  };
}

export function compare(
  left: Table,
  right: Table,
  a: Page & { keys: Pair[]; fields: Field[]; duplicates: "report" | "sum"; kind?: Kind },
) {
  if (a.duplicates === "sum" && (!a.fields.length || a.fields.some((f) => f.mode !== "decimal")))
    throw new InputError("汇总对账需要至少一列，且所有对比字段均须为 decimal。");
  const fields = a.fields.map((f) => {
    const rightName = f.right ?? f.left;
    if (f.tolerance !== undefined && f.mode !== "decimal")
      throw new InputError("只有 decimal 字段支持容差。");
    const tolerance = decimal(f.tolerance ?? "0");
    if (tolerance === undefined || tolerance < 0n) throw new InputError("容差必须为非负十进制数。");
    return { ...f, right: rightName, i: left.index(f.left), j: right.index(rightName), tolerance };
  });
  const l = group(
      left,
      a.keys.map((k) => k.left),
    ),
    r = group(
      right,
      a.keys.map((k) => k.right ?? k.left),
    );
  const counts: Record<Kind, number> = {
    invalid_key: 0,
    duplicate: 0,
    left_only: 0,
    right_only: 0,
    different: 0,
    invalid_number: 0,
  };
  const rows: unknown[] = [];
  const start = (a.page - 1) * a.limit;
  let total = 0,
    matched = 0,
    duplicatedKeys = 0;
  function issue(kind: Kind, key: string[], ls: Row[], rs: Row[], details: unknown[] = []) {
    counts[kind]++;
    if (a.kind && kind !== a.kind) return;
    if (total++ < start || rows.length >= a.limit) return;
    rows.push({
      kind,
      key: key.map(sample),
      leftCount: ls.length,
      rightCount: rs.length,
      leftRows: lines(ls),
      rightRows: lines(rs),
      details,
    });
  }
  for (const row of l.missing) issue("invalid_key", [], [row], []);
  for (const row of r.missing) issue("invalid_key", [], [], [row]);
  for (const key of new Set([...l.groups.keys(), ...r.groups.keys()])) {
    const x = l.groups.get(key),
      y = r.groups.get(key),
      parts = x?.key ?? y?.key ?? [];
    const ls = x?.rows ?? [],
      rs = y?.rows ?? [];
    const dup = ls.length > 1 || rs.length > 1;
    if (dup) duplicatedKeys++;
    if (!x || !y) {
      issue(x ? "left_only" : "right_only", parts, ls, rs);
      continue;
    }
    if (dup && a.duplicates === "report") {
      issue("duplicate", parts, ls, rs);
      continue;
    }
    let invalid = false;
    const details = [];
    for (const f of fields) {
      const columns = { leftField: f.left, rightField: f.right };
      if (f.mode === "decimal") {
        const leftTotal = sum(ls, f.i),
          rightTotal = sum(rs, f.j);
        const first = leftTotal.value,
          last = rightTotal.value;
        if (first === undefined || last === undefined) {
          invalid = true;
          details.push({
            ...columns,
            invalidLeftRows: leftTotal.invalid.slice(0, 10),
            invalidRightRows: rightTotal.invalid.slice(0, 10),
          });
        } else {
          const diff = last - first;
          if (diff > f.tolerance || diff < -f.tolerance)
            details.push({
              ...columns,
              left: display(first),
              right: display(last),
              rightMinusLeft: display(diff),
            });
        }
      } else if (ls[0] && rs[0]) {
        const first = read(ls[0], f.i),
          last = read(rs[0], f.j);
        if (first !== last) details.push({ ...columns, left: sample(first), right: sample(last) });
      }
    }
    if (details.length) issue(invalid ? "invalid_number" : "different", parts, ls, rs, details);
    else matched++;
  }
  return {
    left: left.info,
    right: right.info,
    keys: a.keys,
    fields: a.fields,
    duplicates: a.duplicates,
    duplicatedKeys,
    matched,
    counts,
    total,
    page: a.page,
    limit: a.limit,
    nextPage: start + rows.length < total ? a.page + 1 : undefined,
    items: rows,
    partial: !!(counts.invalid_key || counts.duplicate || counts.invalid_number),
    basis:
      "matched 统计一致的有效键。无效键按行计，其他差异按键计。行号最多展示 12 个，文本样本超过 180 字会截断。",
  };
}
