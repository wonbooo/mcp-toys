import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { FileScope } from "mcp-toys-local";
import { readResult } from "mcp-toys-operations";
import { z } from "zod";
import { search, tail, topErrors } from "./logs.ts";

const path = z.string().min(1).max(480);
const annotations = { readOnlyHint: true, openWorldHint: false };
const paging = {
  page: z.number().int().min(1).max(150000).default(1),
  limit: z.number().int().min(1).max(40).default(15),
};
const params = {
  files: z.array(path).min(1).max(6).describe("根目录内的相对路径，最多六个文件"),
  encoding: z.enum(["utf-8", "gb18030", "utf-16le"]).default("utf-8"),
  timezone: z.string().max(64).default("Asia/Shanghai").describe("仅用于解释未带时区的日志时间"),
  from: z.iso.datetime({ offset: true }).optional(),
  until: z.iso.datetime({ offset: true }).optional(),
  ...paging,
};

export function createServer(root = process.env.LOG_TRIAGE_ROOT) {
  const scope = new FileScope(root, "LOG_TRIAGE_ROOT", [".log", ".txt", ".jsonl", ".ndjson"]);
  const server = new McpServer({ name: "log-triage-mcp", version: "0.1.0" });
  server.registerTool(
    "log_list",
    {
      description: "列出允许访问的日志子目录和文件大小，只返回相对路径。",
      inputSchema: { directory: path.optional(), ...paging },
      annotations,
    },
    (a) => readResult(() => scope.list(a.directory ?? "", a.page, a.limit)),
  );
  server.registerTool(
    "log_tail",
    {
      description: "从任意大小的日志文件末尾最多读取 1 MiB，按原顺序展示最近匹配的脱敏行。",
      inputSchema: {
        file: path,
        keyword: z.string().trim().min(1).max(160).optional(),
        encoding: params.encoding,
        limit: z.number().int().min(1).max(60).default(25),
      },
      annotations,
    },
    (a) => readResult(() => tail(scope, a)),
  );
  server.registerTool(
    "log_search",
    {
      description:
        "在所选文件中按字面关键词、时间和日志级别筛选。合并常见堆栈续行，返回行号和脱敏片段。",
      inputSchema: {
        ...params,
        keyword: z.string().trim().min(1).max(160).optional(),
        level: z.enum(["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL", "UNKNOWN"]).optional(),
      },
      annotations,
    },
    (a) => readResult(() => search(scope, a)),
  );
  server.registerTool(
    "log_trace",
    {
      description: "按请求号、traceId 或业务单号跨文件还原时间线并计算已知首尾间隔。",
      inputSchema: {
        ...params,
        traceId: z
          .string()
          .trim()
          .regex(/^[\p{L}\p{N}_./:-]{1,128}$/u),
      },
      annotations,
    },
    (a) => readResult(() => search(scope, a)),
  );
  server.registerTool(
    "log_top_errors",
    {
      description: "按异常首行聚合常见错误，统计次数、首末时间和典型样本，可选警告。",
      inputSchema: { ...params, includeWarnings: z.boolean().default(false) },
      annotations,
    },
    (a) => readResult(() => topErrors(scope, a)),
  );
  return server;
}
