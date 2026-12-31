import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { FeishuClient } from "feishu-client";
import { z } from "zod";
import { runTool, type WriteGate } from "../operations.ts";
export function registerSchedule(server: McpServer, client: FeishuClient, writeGate: WriteGate) {
  server.registerTool(
    "feishu_list_my_tasks",
    {
      title: "我的飞书任务",
      description:
        "列出“我负责的”飞书任务。只支持用户身份，需要先在 feishu-client 包里完成 OAuth 登录。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        completed: z
          .boolean()
          .optional()
          .describe("true 只看已完成，false 只看未完成；不传返回全部"),
        limit: z.number().int().min(1).max(200).optional().describe("返回条数，默认 100"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.task.listMyTasks({
          completed: args.completed,
          limit: args.limit,
          pageToken: args.pageToken,
        }),
      ),
  );

  server.registerTool(
    "feishu_create_task",
    {
      title: "创建飞书任务",
      description:
        "创建一个飞书任务，可设置截止时间和负责人/关注人。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        summary: z.string().trim().min(1).max(3000).describe("任务标题"),
        description: z.string().max(3000).optional().describe("任务描述"),
        due: z
          .union([z.string(), z.number()])
          .optional()
          .describe("截止时间，ISO 时间或 epoch（秒/毫秒）"),
        isAllDay: z.boolean().optional().describe("截止时间是否只精确到日期"),
        assignees: z.array(z.string()).max(50).optional().describe("负责人 open_id 列表"),
        followers: z.array(z.string()).max(50).optional().describe("关注人 open_id 列表"),
        previewId: z.string().optional().describe("执行时传入本次预览返回的 previewId"),
        confirm: z
          .boolean()
          .optional()
          .describe("写操作必须为 true 才执行；省略或 false 时返回 dry-run 预览"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() => {
        const members = [
          ...(args.assignees ?? []).map((id) => ({ id, role: "assignee" as const })),
          ...(args.followers ?? []).map((id) => ({ id, role: "follower" as const })),
        ];
        return writeGate(
          args,
          "create_task",
          {
            summary: args.summary,
            description: args.description,
            due: args.due,
            isAllDay: args.isAllDay,
            assignees: args.assignees,
            followers: args.followers,
          },
          () =>
            client.task.createTask({
              summary: args.summary,
              description: args.description,
              due: args.due,
              isAllDay: args.isAllDay,
              members: members.length > 0 ? members : undefined,
            }),
        );
      }),
  );

  server.registerTool(
    "feishu_complete_task",
    {
      title: "完成或恢复飞书任务",
      description:
        "把任务标记为完成，或传 completed=false 恢复为未完成。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        taskGuid: z.string().describe("任务 GUID，可用 feishu_list_my_tasks 获取"),
        completed: z.boolean().optional().describe("true 标记完成，false 恢复未完成，默认 true"),
        previewId: z.string().optional().describe("执行时传入本次预览返回的 previewId"),
        confirm: z
          .boolean()
          .optional()
          .describe("写操作必须为 true 才执行；省略或 false 时返回 dry-run 预览"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) => {
      const completed = args.completed ?? true;
      return runTool(() =>
        writeGate(args, "complete_task", { taskGuid: args.taskGuid, completed }, () =>
          client.task.setTaskCompleted(args.taskGuid, completed),
        ),
      );
    },
  );

  server.registerTool(
    "feishu_list_events",
    {
      title: "飞书日历日程",
      description:
        "列出日历在时间区间内的日程。不传 calendarId 时使用当前用户的主日历（需要用户身份登录）。带时间区间时接口不分页，超出 limit 会截断。",
      inputSchema: {
        calendarId: z.string().optional().describe("日历 ID；不传则用当前用户主日历"),
        startTime: z
          .union([z.string(), z.number()])
          .optional()
          .describe("开始时间，ISO 或 epoch；默认现在"),
        endTime: z
          .union([z.string(), z.number()])
          .optional()
          .describe("结束时间，ISO 或 epoch；默认开始时间 + 7 天"),
        limit: z.number().int().min(1).max(1000).optional().describe("返回条数，默认 100"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.calendar.listEvents({
          calendarId: args.calendarId,
          startTime: args.startTime,
          endTime: args.endTime,
          limit: args.limit,
        }),
      ),
  );

  server.registerTool(
    "feishu_create_event",
    {
      title: "创建飞书日程",
      description:
        "在指定日历（默认当前用户主日历）创建日程，可邀请参与人。需要用户身份登录和 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        calendarId: z.string().optional().describe("日历 ID；不传则用当前用户主日历"),
        summary: z.string().trim().min(1).describe("日程标题"),
        description: z.string().optional().describe("日程描述，支持 HTML"),
        startTime: z.union([z.string(), z.number()]).describe("开始时间，ISO 或 epoch（秒/毫秒）"),
        endTime: z.union([z.string(), z.number()]).describe("结束时间，ISO 或 epoch（秒/毫秒）"),
        timezone: z.string().optional().describe("IANA 时区，默认 Asia/Shanghai"),
        location: z.string().optional().describe("地点名称"),
        needNotification: z.boolean().default(true).describe("是否通知参与人"),
        attendees: z
          .array(z.string().trim().min(1))
          .max(100)
          .optional()
          .describe("参与人 open_id 列表"),
        visibility: z
          .enum(["default", "public", "private"])
          .optional()
          .describe("公开范围，默认 default"),
        freeBusyStatus: z.enum(["busy", "free"]).optional().describe("忙闲状态，默认 busy"),
        previewId: z.string().optional().describe("执行时传入本次预览返回的 previewId"),
        confirm: z
          .boolean()
          .optional()
          .describe("写操作必须为 true 才执行；省略或 false 时返回 dry-run 预览"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        writeGate(
          args,
          "create_event",
          {
            calendarId: args.calendarId,
            summary: args.summary,
            description: args.description,
            startTime: args.startTime,
            endTime: args.endTime,
            timezone: args.timezone,
            location: args.location,
            attendees: args.attendees,
            needNotification: args.needNotification,
            visibility: args.visibility,
            freeBusyStatus: args.freeBusyStatus,
          },
          () =>
            client.calendar.createEvent({
              calendarId: args.calendarId,
              summary: args.summary,
              description: args.description,
              startTime: args.startTime,
              endTime: args.endTime,
              timezone: args.timezone,
              location: args.location,
              attendees: args.attendees,
              needNotification: args.needNotification,
              visibility: args.visibility,
              freeBusyStatus: args.freeBusyStatus,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_freebusy",
    {
      title: "查询飞书忙闲",
      description:
        "查询指定用户（默认当前用户）主日历在时间区间内的忙闲信息。时间区间不能超过 90 天；不传 userId 时需要用户身份登录。",
      inputSchema: {
        userId: z.string().optional().describe("用户 open_id；不传则查当前用户"),
        startTime: z.union([z.string(), z.number()]).describe("开始时间，ISO 或 epoch（秒/毫秒）"),
        endTime: z.union([z.string(), z.number()]).describe("结束时间，ISO 或 epoch（秒/毫秒）"),
        onlyBusy: z.boolean().optional().describe("只返回忙碌时段，默认 true"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.calendar.freebusy({
          userId: args.userId,
          startTime: args.startTime,
          endTime: args.endTime,
          onlyBusy: args.onlyBusy,
        }),
      ),
  );
}
