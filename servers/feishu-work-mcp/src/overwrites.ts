import type { FeishuClient, Raw } from "feishu-client";

type RecordChange = { recordId: string; fields: Raw };
type Change = { target: string; before: unknown; after: unknown; revision?: unknown };
export function overwrite(client: FeishuClient, action: string, p: Raw) {
  if (action === "write_sheet")
    return async () => {
      const values = p.values as unknown[][];
      if (!values.every((row) => row.length > 0) || values.flat().length > 10000)
        throw new Error("每行不能为空，每次最多写入一万个单元格。");
      const range = String(p.range);
      const bounds = range
        .split("!")
        .at(-1)
        ?.match(/^([A-Z]+)([1-9]\d*)(?::([A-Z]+)([1-9]\d*))?$/i);
      const column = (s: string) =>
        Array.from(s.toUpperCase()).reduce((n, v) => n * 26 + v.charCodeAt(0) - 64, 0);
      if (bounds?.[1] && bounds[3]) {
        const width = column(bounds[3]) - column(bounds[1]) + 1;
        const height = Number(bounds[4]) - Number(bounds[2]) + 1;
        if (
          width < 1 ||
          height < 1 ||
          values.length > height ||
          values.some((r) => r.length > width)
        )
          throw new Error("输入超出预览范围，请调整 range。");
      }
      if (bounds?.[1] && !bounds[3] && (values.length > 1 || values[0]?.length !== 1))
        throw new Error("写入多个单元格时请提供完整 range。");
      const read = await client.sheets.readValues({
        spreadsheet: String(p.spreadsheet),
        range: String(p.range),
        valueRenderOption: "Formula",
      });
      const cells = values.flatMap((row, i) =>
        row.map((v, j) => ({
          target: `R${i + 1}C${j + 1}`,
          before: read.values[i]?.[j] ?? null,
          after: typeof v === "boolean" ? String(v) : v,
          revision: read.revision,
        })),
      );
      return report(cells);
    };
  if (
    action === "bitable_update_record" ||
    (action === "bitable_batch_records" && p.action === "update")
  )
    return async () => {
      const records = (p.records ?? [p]) as RecordChange[];
      if (new Set(records.map((r) => r.recordId)).size !== records.length)
        throw new Error("请合并同一记录的多处变更。");
      const all: Change[] = [];
      for (let i = 0; i < records.length; i += 4) {
        const batch = await Promise.all(
          records.slice(i, i + 4).map(async (r) => {
            if (!Object.keys(r.fields).length) throw new Error("更新字段不能为空。");
            const prev = await client.bitable.getRecord({
              appToken: String(p.appToken),
              tableId: String(p.tableId),
              recordId: r.recordId,
            });
            return Object.entries(r.fields).map(([field, after]) => ({
              target: `${r.recordId}/${field}`,
              before: prev.fields[field] ?? null,
              after,
              revision: prev.revision,
            }));
          }),
        );
        all.push(...batch.flat());
      }
      return report(all);
    };
}
function report(changes: Change[]) {
  const changed = changes.filter((c) => !Bun.deepEquals(c.before, c.after, true));
  return {
    checked: changes.length,
    overwritten: changed.filter((c) => c.before !== null && c.before !== "").length,
    changes: changed,
    snapshot: changes,
  };
}
export async function verifyOverwrite(read: NonNullable<ReturnType<typeof overwrite>>) {
  try {
    const { checked, changes } = await read();
    return {
      checked,
      mismatched: changes.map((c) => c.target),
      partial: changes.length > 0,
      needsReview: changes.length > 0,
    };
  } catch {
    return { partial: true, needsReview: true, warning: "已提交，回读失败，请检查目标后再操作。" };
  }
}
