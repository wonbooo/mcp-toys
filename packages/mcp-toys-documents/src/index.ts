import { extname } from "node:path";
import { Unzip, UnzipInflate } from "fflate";
import { decode, FileScope } from "mcp-toys-local";
import { InputError } from "mcp-toys-operations";
import { SaxesParser } from "saxes";

export function documents(key: string) {
  return new FileScope(process.env[key], key, [
    ".txt",
    ".md",
    ".mdx",
    ".markdown",
    ".docx",
    ".pdf",
    ".rst",
  ]);
}
function word(bytes: Uint8Array) {
  let count = 0,
    size = 0,
    found = false,
    complete = false;
  const chunks: Uint8Array[] = [];
  const stream = new Unzip((entry) => {
    if (++count > 2000) throw new InputError("DOCX 条目过多。");
    if (entry.name !== "word/document.xml") return;
    if (found) throw new InputError("重复的文档主体。");
    found = true;
    entry.ondata = (error, chunk, final) => {
      if (error) throw error;
      size += chunk.length;
      if (size > 12_000_000) throw new InputError("文档主体解压后过大。");
      chunks.push(chunk);
      complete = final;
    };
    entry.start();
  });
  stream.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 8192)
    stream.push(bytes.subarray(i, i + 8192), i + 8192 >= bytes.length);
  if (!complete) throw new InputError("无法读取 DOCX 主体。");
  const xml = new SaxesParser({ xmlns: false });
  let inside = false,
    deleted = 0;
  const text: string[] = [];
  xml.on("doctype", () => {
    throw new InputError("不允许带 DTD 的文件。");
  });
  xml.on("opentag", (tag) => {
    const local = tag.name.split(":").pop();
    if (local === "del") deleted++;
    if (deleted) return;
    if (local === "t") inside = true;
    if (local === "tab") text.push("\t");
    if (local === "br" || local === "cr") text.push("\n");
  });
  xml.on("text", (s) => {
    if (inside && !deleted) text.push(s);
  });
  xml.on("closetag", (tag) => {
    const local = tag.name.split(":").pop();
    if (local === "del") deleted--;
    if (local === "t") inside = false;
    if (!deleted && local === "p") text.push("\n");
  });
  xml.write(decode(Buffer.concat(chunks), "utf-8")).close();
  return text.join("");
}
export async function extract(file: string, bytes: Uint8Array) {
  const ext = extname(file).toLowerCase();
  let pages: string[];
  if (ext === ".pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
    try {
      if (pdf.numPages > 150) throw new InputError("单个 PDF 最多 150 页。");
      pages = (await extractText(pdf)).text;
    } finally {
      await pdf.loadingTask.destroy();
    }
    if (!pages.some((s) => s.trim()))
      throw new InputError("PDF 未提取到文字，扫描件请先识别文字。");
  } else pages = [ext === ".docx" ? word(bytes) : decode(bytes, "utf-8")];
  if (pages.join("").length > 1_500_000) throw new InputError("正文超过 150 万字符，请拆分文件。");
  let heading = "";
  const lines = pages.flatMap((s, index) =>
    s
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((text) => {
        if (/^#{1,6}\s/.test(text)) heading = text.slice(0, 160);
        return { text, heading, page: ext === ".pdf" ? index + 1 : undefined };
      }),
  );
  return lines.map((row, i) => ({ ...row, line: i + 1 }));
}
export async function readDoc(scope: FileScope, file: string) {
  const input = await scope.read(file, 8_000_000);
  if (input.grew) throw new InputError("文件已发生变化，请重试。");
  return { file, modified: input.modified, lines: await extract(file, input.bytes) };
}
