import { diffLines } from "diff";
import { documents, readDoc } from "mcp-toys-documents";
import { mask, paging, server, short, tool } from "mcp-toys-kit";
import { InputError, pageOf } from "mcp-toys-operations";
import { z } from "zod";

type Doc = Awaited<ReturnType<typeof readDoc>>;
export function compare(left: Doc, right: Doc, ignoreSpace: boolean) {
  const normalized = (doc: Doc) =>
    doc.lines
      .map((row) => (ignoreSpace ? row.text.trim().replace(/\s+/g, " ") : row.text))
      .join("\n");
  const changes = diffLines(normalized(left), normalized(right), {
    timeout: 2000,
    maxEditLength: 12000,
  });
  if (!changes) throw new InputError("差异过多或比较超时，请拆分文档。");
  let from = 0,
    to = 0,
    added = 0,
    removed = 0;
  const items = [];
  for (const c of changes) {
    if (c.added || c.removed) {
      const source = c.added ? right : left,
        index = c.added ? to : from;
      const row = source.lines[index];
      const content = mask(c.value);
      items.push({
        kind: c.added ? "added" : "removed",
        file: source.file,
        line: index + 1,
        page: row?.page,
        heading: mask(row?.heading ?? ""),
        count: c.count,
        text: content.slice(0, 3200),
        truncated: content.length > 3200,
      });
      if (c.added) added += c.count;
      else removed += c.count;
    }
    if (!c.added) from += c.count;
    if (!c.removed) to += c.count;
  }
  return {
    added,
    removed,
    items,
    equal: items.length === 0,
    partial: items.some((i) => i.truncated),
  };
}
export function createServer() {
  const mcp = server("document-compare-mcp");
  const scope = documents("DOCUMENT_ROOT");
  tool(
    mcp,
    "document_list",
    "列出可比较文档。",
    { directory: z.string().default(""), ...paging },
    (a) => scope.list(a.directory, a.page, a.limit),
  );
  tool(
    mcp,
    "document_read",
    "按正文行读取文档。超长行可通过字符偏移继续读取。",
    {
      file: short,
      from: z.int().min(1).default(1),
      offset: z.int().min(0).default(0),
      count: z.int().min(1).max(60).default(20),
    },
    async (a) => {
      const { file, modified, lines } = await readDoc(scope, a.file);
      const items = lines.slice(a.from - 1, a.from + a.count - 1).map((row) => ({
        ...row,
        heading: mask(row.heading),
        text: mask(row.text).slice(a.offset, a.offset + 3500),
        more: row.text.length > a.offset + 3500,
      }));
      return { file, modified, items, total: lines.length };
    },
  );
  tool(
    mcp,
    "document_compare",
    "比较 DOCX、文本 PDF、Markdown 等正文，按页展示增删、行号及章节。",
    { before: short, after: short, ignoreSpace: z.boolean().default(false), ...paging },
    async (a) => {
      const left = await readDoc(scope, a.before),
        right = await readDoc(scope, a.after);
      const { items, ...meta } = compare(left, right, a.ignoreSpace);
      return {
        ...meta,
        beforeModified: left.modified,
        afterModified: right.modified,
        ...pageOf(items, a.page, a.limit),
      };
    },
  );
  return mcp;
}
