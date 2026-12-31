import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readResult } from "mcp-toys-operations";
import { z } from "zod";
import { clients, daily, describe, focus, report } from "./work.ts";

const annotations = { readOnlyHint: true, openWorldHint: true };
const timezone = z.string().trim().min(1).max(80).default("Asia/Shanghai");
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const day = {
  date: z.iso.date().optional(),
  timezone,
  calendarId: z.string().trim().min(1).max(200).optional(),
  workStart: time.default("09:00"),
  workEnd: time.default("18:00"),
  minMinutes: z.number().int().min(5).max(720).default(45),
};
const maxSources = z
  .number()
  .int()
  .min(1)
  .max(100)
  .default(25)
  .describe("每次最多扫描多少个执行或产品");
export function createServer(config = clients()) {
  const server = new McpServer({ name: "feishu-zentao-brief-mcp", version: "0.1.0" });
  server.registerTool(
    "work_sources",
    {
      description: "检查飞书与禅道配置是否齐全，不联网，不显示账号和凭据。",
      inputSchema: {},
      annotations: { ...annotations, openWorldHint: false },
    },
    () => readResult(() => describe(config)),
  );
  server.registerTool(
    "work_daily_brief",
    {
      description:
        "合并飞书日程、负责的任务，以及禅道指派给我的任务和激活 Bug，分别列出已逾期、当天到期、未来和未排期。可单独选择来源。",
      inputSchema: {
        ...day,
        maxSources,
        limit: z.number().int().min(1).max(40).default(12).describe("每个分组展示条数"),
        sources: z
          .array(z.enum(["feishu_calendar", "feishu_tasks", "zentao_tasks", "zentao_bugs"]))
          .min(1)
          .max(4)
          .default(["feishu_calendar", "feishu_tasks", "zentao_tasks", "zentao_bugs"]),
      },
      annotations,
    },
    (a) => readResult(() => daily(config, a)),
  );
  server.registerTool(
    "work_focus_slots",
    {
      description: "合并飞书忙碌日程，在指定工作时段内寻找连续空档。日程不完整时不推断空档。",
      inputSchema: day,
      annotations,
    },
    (a) => readResult(() => focus(config, a)),
  );
  server.registerTool(
    "work_report",
    {
      description:
        "生成已完成任务的日报、周报或月报草稿，范围最多 31 天，含首尾日期。列出来源和未覆盖范围，不创建文档也不发消息。",
      inputSchema: {
        timezone,
        maxSources,
        start: z.iso.date(),
        end: z.iso.date(),
        sources: z
          .array(z.enum(["feishu_tasks", "zentao_tasks"]))
          .min(1)
          .max(2)
          .default(["feishu_tasks", "zentao_tasks"]),
        limit: z.number().int().min(1).max(100).default(50),
      },
      annotations,
    },
    (a) => readResult(() => report(config, a)),
  );
  return server;
}
