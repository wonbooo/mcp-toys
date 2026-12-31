import { posix } from "node:path";
import { Unzip, UnzipInflate } from "fflate";
import { decode } from "mcp-toys-local";
import { InputError } from "mcp-toys-operations";
import { SaxesParser } from "saxes";

type Row = { line: number; cells: string[] };
const maxExpanded = 36 * 1024 * 1024;

// 只在内存解压工作表、工作簿关系和共享字符串，按实际展开后的字节计数。
function parts(bytes: Uint8Array) {
  const entries = new Map<string, Uint8Array>();
  const names = new Set<string>();
  let expanded = 0,
    count = 0;
  const stream = new Unzip((f) => {
    if (++count > 2048) throw new InputError("工作簿包含过多压缩条目。");
    if (
      !/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(
        f.name,
      )
    )
      return;
    if (names.has(f.name)) throw new InputError("工作簿包含重复条目。");
    names.add(f.name);
    const chunks: Uint8Array[] = [];
    f.ondata = (err, chunk, final) => {
      if (err) throw err;
      expanded += chunk.length;
      if (expanded > maxExpanded) throw new InputError("展开的工作簿过大，请拆成多个文件。");
      chunks.push(chunk);
      if (final) entries.set(f.name, Buffer.concat(chunks));
    };
    f.start();
  });
  stream.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 16384)
    stream.push(bytes.subarray(i, i + 16384), i + 16384 >= bytes.length);
  if (names.size !== entries.size) throw new InputError("工作簿压缩数据不完整。");
  return entries;
}

function xml(
  bytes: Uint8Array | undefined,
  open: (name: string, a: Record<string, string>) => void,
  close?: (name: string) => void,
  text?: (s: string) => void,
) {
  if (!bytes) throw new InputError("缺少工作簿内容，无法读取此 XLSX。");
  const parser = new SaxesParser({ xmlns: false });
  const local = (name: string) => name.slice(name.lastIndexOf(":") + 1);
  parser.on("doctype", () => {
    throw new InputError("无法处理带 DTD 的工作簿。");
  });
  parser.on("opentag", (tag) => open(local(tag.name), tag.attributes));
  if (close) parser.on("closetag", (tag) => close(local(tag.name)));
  if (text) {
    parser.on("text", text);
    parser.on("cdata", text);
  }
  parser.write(decode(bytes, "utf-8")).close();
}
function cellIndex(name: string) {
  const parts = /^([A-Z]+)(\d+)$/.exec(name);
  if (!parts?.[1]) throw new InputError("工作表包含无效单元格位置。");
  let n = 0;
  for (const c of parts[1]) n = n * 26 + c.charCodeAt(0) - 64;
  if (n > 256) throw new InputError("最多支持 256 列，请先缩小表格。");
  return { index: n - 1, line: Number(parts[2]) };
}
function shared(bytes: Uint8Array | undefined) {
  const values: string[] = [];
  let buf = "",
    capture = false,
    phonetic = false;
  if (bytes)
    xml(
      bytes,
      (name) => {
        if (name === "si") buf = "";
        if (name === "rPh") phonetic = true;
        if (name === "t" && !phonetic) capture = true;
      },
      (name) => {
        if (name === "t") capture = false;
        if (name === "rPh") phonetic = false;
        if (name === "si") values.push(buf);
      },
      (s) => {
        if (capture) buf += s;
      },
    );
  return values;
}

function workbook(bytes: Uint8Array) {
  try {
    const archive = parts(bytes);
    const sheets = new Map<string, string>();
    const rels = new Map<string, string>();
    xml(archive.get("xl/_rels/workbook.xml.rels"), (name, a) => {
      if (name === "Relationship" && a.Id && a.Target && a.TargetMode !== "External") {
        const path = posix.resolve("/xl", a.Target.replaceAll("\\", "/")).slice(1);
        if (path.startsWith("xl/worksheets/")) rels.set(a.Id, path);
      }
    });
    xml(archive.get("xl/workbook.xml"), (name, a) => {
      if (name !== "sheet" || !a.name) return;
      const id = a["r:id"] ?? Object.entries(a).find(([k]) => k.endsWith(":id"))?.[1];
      const target = id && rels.get(id);
      if (target) sheets.set(a.name, target);
    });
    if (!sheets.size) throw new InputError("工作簿不含可读取的工作表。");
    return { sheets, archive };
  } catch (e) {
    if (e instanceof InputError) throw e;
    throw new InputError("工作簿无效或已加密。");
  }
}
export function sheetNames(bytes: Uint8Array) {
  return [...workbook(bytes).sheets.keys()];
}
export function xlsx(bytes: Uint8Array, chosen?: string) {
  try {
    const { sheets, archive } = workbook(bytes);
    const sheet = chosen ?? sheets.keys().next().value;
    if (!sheet || !sheets.has(sheet))
      throw new InputError(
        `找不到指定工作表。可用工作表 ${[...sheets.keys()].slice(0, 24).join("、")}`,
      );
    const strings = shared(archive.get("xl/sharedStrings.xml"));
    const rows: Row[] = [];
    let row: Row | undefined,
      index = -1,
      type = "",
      value = "",
      capture = false,
      formula = false,
      hasValue = false;
    let formulas = 0,
      cells = 0,
      numeric = false,
      characters = 0;
    const file = sheets.get(sheet);
    xml(
      file ? archive.get(file) : undefined,
      (tag, a) => {
        if (tag === "row") {
          const line = Number(a.r ?? (rows.at(-1)?.line ?? 0) + 1);
          if (!Number.isSafeInteger(line) || line < 1 || line <= (rows.at(-1)?.line ?? 0))
            throw new InputError("工作表行号不正确。");
          row = { line, cells: [] };
        }
        if (!row) return;
        if (tag === "c") {
          const location = a.r ? cellIndex(a.r) : { index: row.cells.length, line: row.line };
          if (location.line !== row.line || row.cells[location.index] !== undefined)
            throw new InputError("单元格位置重复或错位。");
          index = location.index;
          type = a.t ?? "n";
          value = "";
          hasValue = false;
          formula = false;
          if (++cells > 500000) throw new InputError("单元格超过 50 万，请拆分工作簿。");
        }
        if (index === -1) return;
        if (tag === "f") {
          formula = true;
          formulas++;
        }
        if (tag === "v" || (tag === "t" && type === "inlineStr")) {
          capture = true;
          hasValue = true;
        }
      },
      (tag) => {
        if (tag === "v" || tag === "t") capture = false;
        if (tag === "c" && row && index >= 0) {
          if (type === "e" || (formula && (!hasValue || (!value && type === "n"))))
            throw new InputError(
              `第 ${row.line} 行含错误或未缓存的公式，请在表格应用中重新计算并保存。`,
            );
          if (type === "s") {
            if (!/^\d+$/.test(value) || strings[Number(value)] === undefined)
              throw new InputError("无效共享字符串。");
            value = strings[Number(value)] ?? "";
          } else if (type === "b") value = value === "1" ? "TRUE" : "FALSE";
          else if (type === "n" && value !== "") numeric = true;
          characters += value.length;
          if (characters > 24000000) throw new InputError("单元格文本总量过大，请先拆分。");
          if (value !== "") row.cells[index] = value;
          index = -1;
        }
        if (tag === "row" && row) {
          rows.push(row);
          row = undefined;
        }
      },
      (s) => {
        if (capture) value += s;
      },
    );
    const notes = [];
    if (formulas) notes.push(`读取了 ${formulas} 个公式缓存值，未重新计算。`);
    if (numeric)
      notes.push("数字使用文件原值，日期序号和显示格式未转换。需要前导零的编码请存为文本。");
    return { sheet, sheets: [...sheets.keys()], rows, notes };
  } catch (e) {
    if (e instanceof InputError) throw e;
    throw new InputError("无法读取 XLSX，请确认文件完整、未加密并符合标准格式。");
  }
}
