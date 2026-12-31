import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { Previews } from "mcp-toys-operations";
import { ENDPOINT_BY_ID, type EndpointId, type EndpointSpec, type Raw } from "zentao-client";
import { z } from "zod";
import type { ZentaoDomain } from "./client/domain.ts";
import { verify } from "./verify";
export function validateWrite(endpoint: EndpointSpec, body: Raw = {}) {
  if (
    /^(users|tokens|groups)\./.test(endpoint.id) &&
    !process.env.ZENTAO_SENSITIVE_ENDPOINTS?.split(",").includes(endpoint.id)
  )
    throw new Error("敏感操作未授权，请单独配置 ZENTAO_SENSITIVE_ENDPOINTS");
  if (
    endpoint.id === "bugs.update" &&
    Object.hasOwn(body, "assignedTo") &&
    process.env.ZENTAO_EXTENDED_BUG_ASSIGN !== "1"
  )
    throw new Error("指派扩展未启用，请核对 ZENTAO_EXTENDED_BUG_ASSIGN");
  if (
    endpoint.id === "tasks.update" &&
    ["left", "consumed"].some((k) => Object.hasOwn(body, k)) &&
    process.env.ZENTAO_EXTENDED_TASK_PROGRESS !== "1"
  )
    throw new Error("工时扩展未启用，请核对 ZENTAO_EXTENDED_TASK_PROGRESS");
  for (const f of endpoint.bodyFields) {
    const value = body[f.name];
    if (
      value == null ||
      (typeof value === "string" && !value.trim()) ||
      (Array.isArray(value) && !value.length)
    ) {
      if (f.required) throw new Error(`缺少必填字段 ${f.name}（${f.description}）`);
      continue;
    }
    if (
      (f.type === "integer" && !Number.isInteger(value)) ||
      (f.type === "number" && typeof value !== "number") ||
      (f.type === "string" && typeof value !== "string") ||
      (f.type === "array" && !Array.isArray(value))
    )
      throw new Error(`${f.name} 必须是 ${f.type}`);
  }
}
const operations = {
  zentao_assign_bug: "bugs.update",
  zentao_update_progress: "tasks.update",
  zentao_create_bug: "bugs.create",
  zentao_resolve_bug: "bugs.resolve",
  zentao_close_bug: "bugs.close",
  zentao_activate_bug: "bugs.activate",
  zentao_update_bug: "bugs.update",
  zentao_create_task: "tasks.create",
  zentao_assign_task: "tasks.update",
  zentao_start_task: "tasks.start",
  zentao_finish_task: "tasks.finish",
  zentao_close_task: "tasks.close",
  zentao_activate_task: "tasks.activate",
  zentao_update_task: "tasks.update",
} satisfies Record<string, EndpointId>;
const targets: Record<string, string> = {
  resolve: "resolved",
  close: "closed",
  start: "doing",
  finish: "done",
};
export function registerWork(
  server: McpServer,
  domain: ZentaoDomain,
  options: { enableWrite: boolean },
  run: (f: () => Promise<unknown>) => Promise<CallToolResult>,
) {
  const previews = new Previews();
  for (const [name, action] of Object.entries(operations)) {
    const endpoint = ENDPOINT_BY_ID[action];
    const bug = action.startsWith("bugs."),
      creating = action.endsWith(".create");
    const schema: Record<string, z.ZodType> = {
      confirm: z.boolean().optional(),
      previewId: z.string().optional(),
    };
    if (!creating) schema.id = z.number().int().positive();
    if (name === "zentao_assign_bug") schema.assignedTo = z.string().trim().min(1);
    if (name === "zentao_update_progress") {
      schema.consumed = z.number().nonnegative();
      schema.left = z.number().nonnegative();
    }
    for (const f of endpoint.bodyFields) {
      if (
        name === "zentao_assign_bug" ||
        name === "zentao_update_progress" ||
        (name === "zentao_assign_task" && f.name !== "assignedTo")
      )
        continue;
      const type =
        f.type === "integer"
          ? z.number().int()
          : f.type === "number"
            ? z.number().nonnegative()
            : f.type === "array"
              ? z.array(z.string()).min(1)
              : z.string().trim().min(1);
      schema[f.name] = (
        f.required || (name === "zentao_assign_task" && f.name === "assignedTo")
          ? type
          : type.optional()
      ).describe(f.description ?? f.name);
    }
    server.registerTool(
      name,
      {
        description: `禅道 ${action}。预览当前值与变更，确认后执行并回读。`,
        inputSchema: schema,
        annotations: { readOnlyHint: false, openWorldHint: true },
      },
      async (args) =>
        run(async () => {
          if (!options.enableWrite) throw new Error("写操作未启用，请设置 ZENTAO_ENABLE_WRITE=1");
          const { id, confirm, previewId, ...body } = args as {
            id?: number;
            confirm?: boolean;
            previewId?: string;
          } & Raw;
          if (name === "zentao_assign_bug" && process.env.ZENTAO_EXTENDED_BUG_ASSIGN !== "1")
            throw new Error(
              "目录没有独立指派 Bug 端点。仅在实例确认支持 bugs.update 的 assignedTo 字段时启用 ZENTAO_EXTENDED_BUG_ASSIGN=1。解决、激活时可以直接传 assignedTo。",
            );
          if (
            name === "zentao_update_progress" &&
            process.env.ZENTAO_EXTENDED_TASK_PROGRESS !== "1"
          )
            throw new Error(
              "此工具设置累计已用与剩余工时。仅在实例支持 tasks.update 的 consumed 和 left 字段时启用 ZENTAO_EXTENDED_TASK_PROGRESS=1。开始或完成请用对应专用工具。",
            );
          validateWrite(endpoint, body);
          if (action.endsWith(".update") && !Object.keys(body).length)
            throw new Error("缺少更新字段");
          const read = (n: number) => (bug ? domain.getBug(n) : domain.getTask(n));
          const before = id ? await read(id) : undefined;
          const pathParams = id ? { [bug ? "bugID" : "taskID"]: id } : undefined;
          const expectedStatus = action.endsWith(".activate")
            ? bug
              ? "active"
              : "doing"
            : targets[action.split(".")[1] ?? ""];
          const dry = previews.check(
            { confirm, previewId },
            name,
            domain.account ?? "token",
            { id, body },
            before,
          );
          if (dry)
            return {
              ...dry,
              before,
              changes: body,
              expectedStatus,
              fields: endpoint.bodyFields,
              unchecked: ["权限与实例自定义枚举需远端确认"],
            };
          const result = await domain.callEndpoint<Raw>(action, { pathParams, body });
          const targetId = id ?? Number(result.id);
          if (!targetId)
            return {
              ...verify(body, {}, expectedStatus),
              needsReview: true,
              partial: true,
              operationId: previewId,
              result,
              warning: "未返回 ID，先核对，勿重复执行",
            };
          try {
            const after = await read(targetId);
            return { operationId: previewId, after, ...verify(body, after, expectedStatus) };
          } catch {
            return {
              ...verify(body, {}, expectedStatus),
              needsReview: true,
              partial: true,
              operationId: previewId,
              targetId,
              warning: "写请求已返回，回读失败，请查详情确认",
            };
          }
        }),
    );
  }
  server.registerTool(
    "zentao_work_overview",
    {
      description: "按项目时区汇总逾期、今日、未来与未排期任务，列出本人今日完成与指派的 Bug。",
      inputSchema: {
        timezone: z.string().default("Asia/Shanghai"),
        date: z.string().date().optional(),
        limit: z.number().int().min(1).max(200).default(50),
        page: z.number().int().positive().default(1),
        refresh: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (a) =>
      run(async () => {
        const day =
          a.date ?? new Intl.DateTimeFormat("sv-SE", { timeZone: a.timezone }).format(new Date());
        const { grouped, ...tasks } = await domain.listMyTasks({
          ...a,
          view: "actionable",
          groupOn: day,
        });
        const completed = domain.account
          ? await domain.listMyTasks({ ...a, view: "completed", finishedOn: day })
          : undefined;
        const bugs = domain.account
          ? await domain.listMyBugs({ ...a, status: "active" })
          : undefined;
        return {
          day,
          timezone: a.timezone,
          ...grouped,
          tasks: { ...tasks, items: undefined },
          completed,
          bugs,
          partial: !domain.account || tasks.partial || completed?.partial || bugs?.partial,
          hint: !domain.account ? "请设置 ZENTAO_ACCOUNT 以查询本人完成任务与 Bug" : undefined,
        };
      }),
  );
}
