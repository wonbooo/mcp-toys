import { documents, readDoc } from "mcp-toys-documents";
import { mask, paging, server, short, tool } from "mcp-toys-kit";
import { InputError, pageOf } from "mcp-toys-operations";
import { z } from "zod";
import { Index } from "./index-cache";
export function createServer() {
  const mcp = server("repo-knowledge-mcp");
  const index = new Index();
  const scope = documents("KNOWLEDGE_ROOT");
  const directory = z.string().max(512).default("");
  tool(mcp, "knowledge_list", "列出目录与可检索的本地文档。", { directory, ...paging }, (a) =>
    scope.list(a.directory, a.page, a.limit),
  );
  tool(
    mcp,
    "knowledge_read",
    "根据检索结果读取正文及相邻行，返回页码及章节。长行可用字符偏移 offset 续读。",
    {
      file: short,
      from: z.int().min(1).default(1),
      count: z.int().min(1).max(80).default(20),
      offset: z.int().min(0).default(0),
    },
    async (a) => {
      const { lines, modified } = await readDoc(scope, a.file);
      const items = lines.slice(a.from - 1, a.from - 1 + a.count).map((r) => ({
        ...r,
        heading: mask(r.heading),
        text: mask(r.text).slice(a.offset, a.offset + 2500),
        truncated: mask(r.text).length > a.offset + 2500,
      }));
      return {
        file: a.file,
        modified,
        total: lines.length,
        items,
        partial: items.some((i) => i.truncated),
        nextLine: a.from + items.length <= lines.length ? a.from + items.length : undefined,
      };
    },
  );
  tool(
    mcp,
    "knowledge_search",
    "按关键词检索正文、标题和文件名，支持中文。返回来源、章节、行号和命中片段。",
    {
      directory,
      query: short.optional(),
      ...paging,
      cache: z.enum(["auto", "refresh", "clear", "status"]).default("auto"),
    },
    async (a) => {
      if (a.cache === "clear") index.clear();
      if (a.cache === "clear" || a.cache === "status") return { index: index.status() };
      if (!a.query) throw new InputError("检索时请提供 query。");
      const started = performance.now();
      let reused = 0;
      const scan = await scope.walk(a.directory, 200, 24_000_000, 8_000_000);
      index.begin(a.directory, scan.files, a.cache === "refresh");
      const terms = [...new Set(a.query.toLowerCase().split(/\s+/))];
      if (terms.length > 10) throw new InputError("请将查询缩小到 10 个词以内。");
      const items: {
        file: string;
        line: number;
        page?: number;
        heading: string;
        snippet: string;
        score: number;
      }[] = [];
      const failed: string[] = [];
      let remaining = 4_000_000;
      for (const file of scan.files) {
        if (remaining <= 0 || items.length >= 3000) {
          scan.partial = true;
          break;
        }
        try {
          const { lines, hit } = await index.load(scope, file, scan.stamps.get(file));
          if (hit) reused++;
          for (const row of lines) {
            const body = row.body,
              heading = row.title,
              path = file.toLowerCase();
            remaining -= body.length + 1;
            if (remaining < 0 || items.length >= 3000) {
              scan.partial = true;
              break;
            }
            if (!terms.every((t) => body.includes(t) || heading.includes(t) || path.includes(t)))
              continue;
            const hits = terms.filter((t) => body.includes(t));
            if (!hits.length && row.line !== 1) continue;
            const score =
              hits.length * 2 +
              terms.filter((t) => heading.includes(t)).length * 5 +
              terms.filter((t) => path.includes(t)).length * 3;
            const start = Math.max(0, body.indexOf(hits[0] ?? "") - 90);
            items.push({
              file,
              line: row.line,
              page: row.page,
              heading: mask(row.heading),
              snippet: mask(row.text).slice(start, start + 340),
              score,
            });
          }
        } catch {
          failed.push(file);
        }
      }
      items.sort((a, b) => b.score - a.score);
      return {
        ...pageOf(items, a.page, a.limit),
        partial: scan.partial || failed.length > 0,
        skipped: scan.skipped,
        failed,
        index: { ...index.status(), reused, elapsedMs: Math.round(performance.now() - started) },
      };
    },
  );
  return mcp;
}
