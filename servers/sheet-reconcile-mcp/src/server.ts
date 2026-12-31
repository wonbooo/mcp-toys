import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { FileScope } from "mcp-toys-local";
import { readResult } from "mcp-toys-operations";
import { z } from "zod";
import { compare, totals } from "./reconcile.ts";
import { inspect, load } from "./table.ts";
import { sheetNames } from "./xlsx.ts";

const col = z.string().trim().min(1).max(120);
const input = {
  file: z.string().min(1).max(480).describe("根目录下的相对路径"),
  sheet: col.optional().describe("XLSX 工作表名称，默认第一张工作表"),
  headerRow: z.number().int().positive().max(1048576).default(1),
  encoding: z.enum(["utf-8", "gb18030", "utf-16le"]).default("utf-8").describe("CSV/TSV 文本编码"),
  delimiter: z.enum([",", ";", "\t", "|"]).optional(),
};
const pair = { left: col, right: col.optional().describe("右表列名，省略时与左表相同") };
const paging = {
  page: z.number().int().min(1).max(200000).default(1),
  limit: z.number().int().min(1).max(25).default(15),
};
const annotations = { readOnlyHint: true, openWorldHint: false };
export function createServer(root = process.env.SHEET_RECONCILE_ROOT) {
  const scope = new FileScope(root, "SHEET_RECONCILE_ROOT", [".xlsx", ".csv", ".tsv"]);
  const server = new McpServer({ name: "sheet-reconcile-mcp", version: "0.1.0" });
  server.registerTool(
    "sheet_list_files",
    {
      description: "列出已授权目录中的表格和子目录。",
      inputSchema: { directory: z.string().max(480).default(""), ...paging },
      annotations,
    },
    (a) => readResult(() => scope.list(a.directory, a.page, a.limit)),
  );
  server.registerTool(
    "sheet_list_sheets",
    {
      description: "只读取 XLSX 工作表名称，适合首页为封面、说明或非标准表头的文件。",
      inputSchema: {
        file: z
          .string()
          .min(1)
          .max(480)
          .regex(/\.xlsx$/i),
      },
      annotations,
    },
    (a) =>
      readResult(async () => ({
        items: sheetNames((await scope.read(a.file, 12 * 1024 * 1024)).bytes),
      })),
  );
  server.registerTool(
    "sheet_inspect",
    {
      description:
        "获取表名、列名、行数、空值、不同值数量，按指定组合键检查重复。默认不输出样本行。",
      inputSchema: {
        ...input,
        sampleRows: z.number().int().min(0).max(5).default(0),
        uniqueBy: z.array(col).max(6).default([]),
      },
      annotations,
    },
    (a) => readResult(async () => inspect(await load(scope, a), a.sampleRows, a.uniqueBy)),
  );
  server.registerTool(
    "sheet_totals",
    {
      description:
        "按指定字段分组精确汇总数量或金额，不指定分组时求整表合计。有空值或非数字时返回异常行号。",
      inputSchema: {
        ...input,
        groupBy: z.array(col).max(6).default([]),
        columns: z.array(col).min(1).max(10),
        ...paging,
      },
      annotations,
    },
    (a) => readResult(async () => totals(await load(scope, a), a)),
  );
  server.registerTool(
    "sheet_reconcile",
    {
      description:
        "按组合键对账两个表格或工作表。保留编码前导零，支持异名列、十进制容差、重复明细汇总，返回差异和来源行号。字段为空时只核对键。",
      inputSchema: {
        left: z.object(input),
        right: z.object(input),
        keys: z.array(z.object(pair)).min(1).max(6),
        fields: z
          .array(
            z.object({
              ...pair,
              mode: z.enum(["text", "decimal"]).default("text"),
              tolerance: z.string().max(96).optional().describe("非负绝对容差，例如 0.01"),
            }),
          )
          .max(8)
          .default([]),
        duplicates: z
          .enum(["report", "sum"])
          .default("report")
          .describe("report 将重复键单列，sum 先按键求和再比较"),
        kind: z
          .enum([
            "left_only",
            "right_only",
            "duplicate",
            "invalid_key",
            "invalid_number",
            "different",
          ])
          .optional(),
        ...paging,
      },
      annotations,
    },
    (a) =>
      readResult(async () => compare(await load(scope, a.left), await load(scope, a.right), a)),
  );
  return server;
}
