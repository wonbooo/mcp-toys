import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { FeishuClient } from "feishu-client";
import { z } from "zod";
import { runTool } from "../operations.ts";
export function registerApproval(server: McpServer, client: FeishuClient) {
  server.registerTool(
    "feishu_get_approval_definition",
    {
      title: "查看飞书审批定义",
      description:
        "按 approval_code 获取审批定义的名称、状态、表单和节点信息，用于了解如何发起或查询该审批。使用应用身份。",
      inputSchema: {
        approvalCode: z.string().describe("审批定义 code，可在审批管理后台的 URL 中获取"),
        locale: z.enum(["zh-CN", "en-US", "ja-JP"]).optional().describe("返回语言"),
        userIdType: z.enum(["open_id", "union_id", "user_id"]).optional().describe("用户 ID 类型"),
        withAdminIds: z.boolean().optional().describe("是否返回审批管理员 ID 列表"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.approval.getDefinition({
          approvalCode: args.approvalCode,
          locale: args.locale,
          userIdType: args.userIdType,
          withAdminIds: args.withAdminIds,
        }),
      ),
  );

  server.registerTool(
    "feishu_list_approval_instances",
    {
      title: "批量获取飞书审批实例 ID",
      description:
        "按审批定义和时间区间批量获取审批实例 instance_code。startTime/endTime 是创建时间区间，支持 ISO 或 epoch。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        approvalCode: z.string().describe("审批定义 code"),
        startTime: z.union([z.string(), z.number()]).describe("创建时间开始，ISO 或 epoch"),
        endTime: z.union([z.string(), z.number()]).describe("创建时间结束，ISO 或 epoch"),
        limit: z.number().int().min(1).max(500).optional().describe("返回实例数，默认 100"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.approval.listInstances({
          approvalCode: args.approvalCode,
          startTime: args.startTime,
          endTime: args.endTime,
          limit: args.limit,
          pageToken: args.pageToken,
        }),
      ),
  );

  server.registerTool(
    "feishu_get_approval_instance",
    {
      title: "获取飞书审批实例详情",
      description:
        "按 instance_code 获取审批实例详情，包括状态、表单、任务、评论和操作时间线。使用应用身份。",
      inputSchema: {
        instanceId: z.string().describe("审批实例 instance_code"),
        locale: z.enum(["zh-CN", "en-US", "ja-JP"]).optional().describe("返回语言"),
        userId: z.string().optional().describe("发起审批的用户 ID"),
        userIdType: z.enum(["open_id", "union_id", "user_id"]).optional().describe("用户 ID 类型"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.approval.getInstance({
          instanceId: args.instanceId,
          locale: args.locale,
          userId: args.userId,
          userIdType: args.userIdType,
        }),
      ),
  );

  server.registerTool(
    "feishu_query_approval_instances",
    {
      title: "查询飞书审批实例",
      description:
        "按用户、审批定义、实例 code 或状态查询审批实例列表。userId/approvalCode/instanceCode 至少提供一个；按时间过滤时两个时间都要给，跨度不超过 30 天。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        userId: z.string().optional().describe("发起审批的用户 ID"),
        approvalCode: z.string().optional().describe("审批定义 code"),
        instanceCode: z.string().optional().describe("审批实例 code"),
        instanceStatus: z
          .enum(["PENDING", "RECALL", "REJECT", "DELETED", "APPROVED", "ALL"])
          .optional()
          .describe("审批实例状态"),
        startTimeFrom: z
          .union([z.string(), z.number()])
          .optional()
          .describe("实例创建时间开始，ISO 或 epoch；必须与 startTimeTo 同时提供"),
        startTimeTo: z
          .union([z.string(), z.number()])
          .optional()
          .describe("实例创建时间结束，ISO 或 epoch；必须与 startTimeFrom 同时提供"),
        limit: z.number().int().min(1).max(100).optional().describe("返回条数，默认 50"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
        userIdType: z.enum(["open_id", "union_id", "user_id"]).optional().describe("用户 ID 类型"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.approval.queryInstances({
          userId: args.userId,
          approvalCode: args.approvalCode,
          instanceCode: args.instanceCode,
          instanceStatus: args.instanceStatus,
          startTimeFrom: args.startTimeFrom,
          startTimeTo: args.startTimeTo,
          limit: args.limit,
          pageToken: args.pageToken,
          userIdType: args.userIdType,
        }),
      ),
  );
}
