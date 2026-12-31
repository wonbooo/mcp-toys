import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type FeishuClient, type Raw, toEpochMillis, toEpochSeconds } from "feishu-client";
import { z } from "zod";
import { runTool, type WriteGate } from "./operations.ts";

const confirm = {
  confirm: z.boolean().optional(),
  previewId: z.string().optional().describe("核对预览后原样传回并设置 confirm=true"),
};
const id = z.string().trim().min(1);
const date = z.union([id, z.number().positive()]);
const write = { readOnlyHint: false, openWorldHint: true };
const read = { readOnlyHint: true, openWorldHint: true };
const user = { tokenType: "user" as const, query: { user_id_type: "open_id" } };
const task = (guid: string) => `/open-apis/task/v2/tasks/${encodeURIComponent(guid)}`;
const exportBase = "/open-apis/drive/v1/export_tasks";
export function registerWork(server: McpServer, client: FeishuClient, gate: WriteGate) {
  const api = client.api;
  server.registerTool(
    "feishu_update_task",
    {
      description: "修改任务标题、说明或截止时间，先获取当前任务。",
      inputSchema: {
        taskGuid: id,
        summary: id.optional(),
        description: z.string().optional(),
        due: date.optional(),
        ...confirm,
      },
      annotations: write,
    },
    async (a) =>
      runTool(async () => {
        const fields = {
          ...(a.summary ? { summary: a.summary } : {}),
          ...(a.description !== undefined ? { description: a.description } : {}),
          ...(a.due ? { due: { timestamp: String(toEpochMillis(a.due)), is_all_day: false } } : {}),
        };
        if (!Object.keys(fields).length) throw new Error("请至少提供一个变更字段");
        const path = task(a.taskGuid);
        return gate(
          a,
          "update_task",
          { taskGuid: a.taskGuid, fields },
          () =>
            api.request("PATCH", path, {
              ...user,
              body: { task: fields, update_fields: Object.keys(fields) },
            }),
          () => api.get(path, user),
        );
      }),
  );
  server.registerTool(
    "feishu_change_task_members",
    {
      description: "按 open_id 增加或移除任务负责人、关注人",
      inputSchema: {
        taskGuid: id,
        action: z.enum(["add", "remove"]),
        role: z.enum(["assignee", "follower"]).default("assignee"),
        openIds: z.array(id).min(1).max(50),
        ...confirm,
      },
      annotations: write,
    },
    async (a) =>
      runTool(async () => {
        const path = task(a.taskGuid),
          members = [...new Set(a.openIds)].map((id) => ({ type: "user", id, role: a.role }));
        return gate(
          a,
          "change_task_members",
          { taskGuid: a.taskGuid, members, action: a.action },
          () => api.post(`${path}/${a.action}_members`, { members }, user),
          () => api.get(path, user),
        );
      }),
  );
  server.registerTool(
    "feishu_create_subtask",
    {
      description: "在指定父任务下创建子任务",
      inputSchema: { parentGuid: id, summary: id, due: date.optional(), ...confirm },
      annotations: write,
    },
    async (a) =>
      runTool(() => {
        const body = {
          summary: a.summary,
          due: a.due ? { timestamp: String(toEpochMillis(a.due)), is_all_day: false } : undefined,
        };
        return gate(a, "create_subtask", { parentGuid: a.parentGuid, ...body }, ({ operationId }) =>
          api.post(`${task(a.parentGuid)}/subtasks`, { ...body, client_token: operationId }, user),
        );
      }),
  );
  server.registerTool(
    "feishu_batch_create_tasks",
    {
      description: "逐项创建任务，遇错停止并列出已创建、需核对和未执行项。",
      inputSchema: {
        tasks: z
          .array(z.object({ summary: id, due: date.optional() }))
          .min(1)
          .max(20),
        ...confirm,
      },
      annotations: write,
    },
    async (a) =>
      runTool(() => {
        for (const entry of a.tasks) if (entry.due) toEpochMillis(entry.due);
        return gate(a, "batch_create_tasks", a.tasks, async () => {
          const created = [];
          for (const [index, item] of a.tasks.entries()) {
            try {
              created.push(await client.task.createTask(item));
            } catch (e) {
              return {
                partial: true,
                created,
                verifyIndex: index,
                error: String(e),
                remaining: a.tasks.slice(index + 1),
              };
            }
          }
          return { created };
        });
      }),
  );
  const event = { calendarId: id, eventId: id, notify: z.boolean().default(true), ...confirm };
  const eventUrl = (a: { calendarId: string; eventId: string }) =>
    "/open-apis/calendar/v4/calendars/" +
    encodeURIComponent(a.calendarId) +
    "/events/" +
    encodeURIComponent(a.eventId);
  server.registerTool(
    "feishu_invite_attendees",
    {
      description: "向已有日程补发邀请。创建日程后部分失败时使用，避免重复创建日程。",
      inputSchema: { ...event, openIds: z.array(id).min(1).max(100) },
      annotations: write,
    },
    async (a) =>
      runTool(async () => {
        const path = eventUrl(a),
          body = {
            attendees: [...new Set(a.openIds)].map((user_id) => ({ type: "user", user_id })),
            need_notification: a.notify,
          };
        return gate(
          a,
          "event_invite",
          { path, ...body },
          () => api.post(`${path}/attendees`, body, user),
          () => api.get(path, user),
        );
      }),
  );
  server.registerTool(
    "feishu_update_event",
    {
      description: "修改日程时间和标题，明确是否通知参与者",
      inputSchema: {
        ...event,
        startTime: date,
        endTime: date,
        summary: id.optional(),
        timezone: id.default("Asia/Shanghai"),
      },
      annotations: write,
    },
    async (a) =>
      runTool(async () => {
        const path = eventUrl(a),
          body = {
            summary: a.summary,
            start_time: {
              timestamp: String(toEpochSeconds(a.startTime, undefined, a.timezone)),
              timezone: a.timezone,
            },
            end_time: {
              timestamp: String(toEpochSeconds(a.endTime, undefined, a.timezone)),
              timezone: a.timezone,
            },
            need_notification: a.notify,
          };
        return gate(
          a,
          "update_event",
          { path, ...body },
          () => api.request("PATCH", path, { ...user, body }),
          () => api.get(path, user),
        );
      }),
  );
  server.registerTool(
    "feishu_cancel_event",
    {
      description: "取消指定日程，默认通知参与者",
      inputSchema: event,
      annotations: { ...write, destructiveHint: true },
    },
    async (a) =>
      runTool(async () => {
        const path = eventUrl(a);
        return gate(
          a,
          "cancel_event",
          { path, notify: a.notify },
          () =>
            api.request("DELETE", path, {
              tokenType: "user",
              query: { need_notification: a.notify },
            }),
          () => api.get(path, user),
        );
      }),
  );
  server.registerTool(
    "feishu_bitable_batch_records",
    {
      description: "批量新增或更新多维表记录。更新必须逐条传 recordId。",
      inputSchema: {
        appToken: id,
        tableId: id,
        action: z.enum(["create", "update"]),
        records: z
          .array(z.object({ recordId: id.optional(), fields: z.record(z.string(), z.unknown()) }))
          .min(1)
          .max(500),
        ...confirm,
      },
      annotations: write,
    },
    async (a) =>
      runTool(() => {
        if (
          a.records.some(
            (r) => Boolean(r.recordId) !== (a.action === "update") || !Object.keys(r.fields).length,
          )
        )
          throw new Error("请检查 recordId 与非空 fields");
        const path =
          "/open-apis/bitable/v1/apps/" +
          encodeURIComponent(a.appToken) +
          "/tables/" +
          encodeURIComponent(a.tableId) +
          "/records/batch_" +
          a.action;
        const records = a.records.map((r) => ({ record_id: r.recordId, fields: r.fields }));
        return gate(a, "bitable_batch_records", { path, records }, () =>
          api.post(path, { records }),
        );
      }),
  );
  server.registerTool(
    "feishu_drive_task_status",
    {
      description: "查询异步移动或删除任务，未完成时保留 taskId 继续查询",
      inputSchema: { taskId: id },
      annotations: read,
    },
    async (a) =>
      runTool(async () => ({
        taskId: a.taskId,
        ...(await api.get<Raw>("/open-apis/drive/v1/files/task_check", {
          query: { task_id: a.taskId },
        })),
      })),
  );
  server.registerTool(
    "feishu_export_document",
    {
      description: "创建在线文档导出任务，凭 ticket 和 token 续查",
      inputSchema: {
        token: id,
        type: z.enum(["doc", "docx", "sheet", "bitable"]),
        extension: z.enum(["docx", "pdf", "xlsx", "csv"]),
        subId: id.optional(),
        ...confirm,
      },
      annotations: write,
    },
    async (a) =>
      runTool(() => {
        if (["doc", "docx"].includes(a.type) !== ["docx", "pdf"].includes(a.extension))
          throw new Error("文件类型与导出格式不匹配");
        const body = { token: a.token, type: a.type, file_extension: a.extension, sub_id: a.subId };
        return gate(a, "export_document", body, () => api.post(exportBase, body));
      }),
  );
  server.registerTool(
    "feishu_export_status",
    {
      description: "查询导出进度，成功后用 file_token 下载导出文件",
      inputSchema: { token: id, ticket: id },
      annotations: read,
    },
    async (a) =>
      runTool(() =>
        api.get(`${exportBase}/${encodeURIComponent(a.ticket)}`, { query: { token: a.token } }),
      ),
  );
  server.registerTool(
    "feishu_download_export",
    {
      description:
        "下载导出文件到 FEISHU_DOWNLOAD_ROOT。覆盖文件需要预览确认。新建文件时显式传 confirm=false 可预览，省略 confirm 时直接新建。",
      inputSchema: { fileToken: id, outputPath: id, overwrite: z.boolean().optional(), ...confirm },
      annotations: { ...write, destructiveHint: true },
    },
    async (a) =>
      runTool(() => {
        const run = ({ expectedTarget }: { expectedTarget?: string } = {}) =>
          client.drive.downloadFile({ ...a, exported: true, expectedTarget });
        return a.overwrite || a.confirm !== undefined || a.previewId !== undefined
          ? gate(
              a,
              "download_export",
              { outputPath: a.outputPath, fileToken: a.fileToken, overwrite: !!a.overwrite },
              run,
            )
          : run();
      }),
  );
}
