import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { FileScope } from "mcp-toys-local";
import { compare, decimal, display, totals } from "../src/reconcile.ts";
import { inspect, load } from "../src/table.ts";
import { sheetNames, xlsx } from "../src/xlsx.ts";

const root = await mkdtemp(join(tmpdir(), "sheet-reconcile-"));
afterAll(() => rm(root, { recursive: true, force: true }));
const scope = new FileScope(root, "TEST", [".csv", ".xlsx", ".tsv"]);
const page = { page: 1, limit: 10 };
const spec = {
  ...page,
  keys: [{ left: "单号", right: "订单" }, { left: "SKU" }],
  fields: [{ left: "金额", right: "实收", mode: "decimal" as const }],
  duplicates: "report" as const,
};
const from = async (file: string, text: string) => {
  await Bun.write(join(root, file), text);
  return load(scope, { file });
};
test("复合键区分前导零、重复、空键、缺行、非法金额和容差", async () => {
  const left = await from(
    "l.csv",
    '\uFEFF单号,SKU,金额,备注\r\n001,A,0.1,"a,b"\r\n001,A,0.2,"two\nlines"\r\n1,A,2.01,\r\n2,B,,\r\n,No,1,\r\n12,B,4,',
  );
  const right = await from("r.tsv", "订单\tSKU\t实收\n001\tA\t0.3\n1\tA\t2.00\n2\tB\t0\n3\tA\t40");
  expect(inspect(left, 0, ["单号", "SKU"]).keyCheck).toEqual({
    uniqueBy: ["单号", "SKU"],
    validKeys: 4,
    missing: 1,
    duplicateKeys: 1,
  });
  const result = compare(left, right, spec);
  expect(result.counts).toEqual({
    duplicate: 1,
    left_only: 1,
    right_only: 1,
    invalid_number: 1,
    invalid_key: 1,
    different: 1,
  });
  expect(result.total).toBe(6);
  const aggregate = compare(left, right, {
    ...spec,
    duplicates: "sum",
    fields: spec.fields.map((f) => ({ ...f, tolerance: "0.01" })),
    limit: 2,
  });
  expect(aggregate).toMatchObject({ matched: 2, total: 4, nextPage: 2 });
  expect(aggregate.counts.different).toBe(0);
  expect(compare(left, right, { ...spec, kind: "different" }).items[0]).toMatchObject({
    key: ["1", "A"],
    details: [{ rightMinusLeft: "-0.01" }],
  });
  expect(() => compare(left, right, { ...spec, duplicates: "sum", fields: [] })).toThrow();
  expect(() => compare(left, right, { ...spec, keys: [{ left: "token" }] })).toThrow();
});
test("十进制加总保持大数、千分位与科学计数精度，非法数值不作为零", async () => {
  const sheet = await from("sum.csv", '类,金额\nA,"9,007,199,254,740,993.99"\nA,0.01\nB,abc');
  const result = totals(sheet, { ...page, columns: ["金额"], groupBy: ["类"] });
  expect(result.items[0]?.totals[0]?.value).toBe("9007199254740994");
  expect(result.items[1]?.totals[0]).toMatchObject({ value: null, invalidRows: [4] });
  for (const n of ["", "10,00", "0.0000000000000000001", "NaN", "12%"])
    expect(decimal(n)).toBeUndefined();
  expect(display(decimal("-12.3e-2") ?? 0n)).toBe("-0.123");
});
function excel(cell: string) {
  return zipSync({
    "xl/workbook.xml": strToU8(
      '<workbook><sheets><sheet name="封面" r:id="a"/><sheet name="明细" r:id="b"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      '<Relationships><Relationship Id="a" Target="worksheets/sheet2.xml"/><Relationship Id="b" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
    ),
    "xl/sharedStrings.xml": strToU8(
      "<sst><si><r><t>单</t></r><r><t>号</t></r></si><si><t>001</t></si></sst>",
    ),
    "xl/worksheets/sheet2.xml": strToU8("<worksheet/>"),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="inlineStr"><is><t>金额</t></is></c></row><row r="5"><c r="A5" t="s"><v>1</v></c>${cell}</row></sheetData></worksheet>`,
    ),
  });
}
test("多工作表、共享与内嵌字符串、缓存公式、跳行和不同表头位置", async () => {
  const buffer = excel('<c r="B5"><f>1+2</f><v>3</v></c>');
  expect(sheetNames(buffer)).toEqual(["封面", "明细"]);
  await Bun.write(join(root, "demo.xlsx"), buffer);
  const sheet = await load(scope, { file: "demo.xlsx", sheet: "明细", headerRow: 2 });
  expect(sheet.columns).toEqual(["单号", "金额"]);
  expect(sheet.data).toEqual([{ line: 5, cells: ["001", "3"] }]);
  expect(sheet.info.notes[0]).toContain("缓存");
  expect(() => xlsx(excel('<c r="B5"><f>1+2</f></c>'), "明细")).toThrow("公式");
  expect(() => xlsx(buffer, "missing")).toThrow();
});
test("空表头、重复表头和错列都不能被误报为一致", async () => {
  await expect(from("dup.csv", "单,单\n1,2")).rejects.toThrow("表头");
  await expect(from("wide.csv", "单,金额\n1,2,3")).rejects.toThrow("超出");
  await expect(from("wrong.csv", "单,,金额\n1,2,3")).rejects.toThrow("表头");
});
