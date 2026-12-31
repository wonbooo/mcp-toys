import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type FeishuClient, FeishuError } from "feishu-client";
import type { Previews } from "mcp-toys-operations";
import { z } from "zod";
import { runTool, type WriteGate } from "../operations.ts";
import type { ServerOptions } from "../server.ts";
export function registerMessages(
  server: McpServer,
  client: FeishuClient,
  writeGate: WriteGate,
  options: ServerOptions,
  previews: Previews,
) {
  server.registerTool(
    "feishu_whoami",
    {
      title: "飞书连接信息",
      description: "检查飞书 API 是否可用，并返回当前身份（用户或应用）。",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => runTool(() => client.identity.whoami()),
  );

  server.registerTool(
    "feishu_find_user",
    {
      title: "查找飞书用户",
      description:
        "按姓名、邮箱或手机号查找飞书用户，返回 open_id 等信息。邮箱/手机号精确匹配；姓名使用 directory search，需要相应权限。",
      inputSchema: {
        query: z.string().optional().describe("姓名、邮箱或手机号关键词；姓名支持模糊搜索"),
        email: z.string().optional().describe("精确邮箱"),
        mobile: z.string().optional().describe("精确手机号，境外号码带国家码"),
        limit: z.number().int().min(1).max(50).optional().describe("返回条数，默认 20"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() => {
        if (!args.query && !args.email && !args.mobile) {
          throw new FeishuError("请提供 query、email 或 mobile 之一。", { kind: "config" });
        }
        return client.identity.findUsers(args);
      }),
  );

  server.registerTool(
    "feishu_list_chats",
    {
      title: "飞书群列表",
      description:
        "列出当前身份（用户或机器人）所在的群聊。发消息到群时，用返回的 chatId 作为 receiveId。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        limit: z.number().int().min(1).max(200).optional().describe("返回条数，默认 100"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() => client.im.listChats({ limit: args.limit, pageToken: args.pageToken })),
  );

  server.registerTool(
    "feishu_list_messages",
    {
      title: "读取群消息",
      description:
        "读取某个群或单聊最近的聊天记录。使用机器人身份，机器人必须在群里；默认读取最近 7 天。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        chatId: z.string().describe("群/单聊 chat_id，可用 feishu_list_chats 获取"),
        startTime: z.string().optional().describe("开始时间，ISO 时间或 epoch 秒；默认 7 天前"),
        endTime: z.string().optional().describe("结束时间，ISO 时间或 epoch 秒；默认现在"),
        limit: z.number().int().min(1).max(200).optional().describe("返回条数，默认 50"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.im.listMessages({
          chatId: args.chatId,
          startTime: args.startTime,
          endTime: args.endTime,
          limit: args.limit,
          pageToken: args.pageToken,
        }),
      ),
  );

  server.registerTool(
    "feishu_send_message",
    {
      title: "发送飞书消息",
      description:
        "以机器人身份发送文本或卡片消息。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。收件人可以是 open_id、chat_id 或邮箱。",
      inputSchema: {
        receiveId: z.string().describe("收件人 ID；类型由 receiveIdType 指定"),
        receiveIdType: z
          .enum(["open_id", "chat_id", "email", "user_id", "union_id"])
          .optional()
          .describe("收件人 ID 类型，默认 open_id"),
        text: z
          .string()
          .refine((s) => s.trim().length > 0)
          .optional()
          .describe("文本内容；与 card 二选一"),
        card: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("飞书卡片 JSON；与 text 二选一"),
        uuid: z.string().optional().describe("去重 uuid，可选"),
        previewId: z.string().optional().describe("执行时传入本次预览返回的 previewId"),
        confirm: z
          .boolean()
          .optional()
          .describe("写操作必须为 true 才执行；省略或 false 时返回 dry-run 预览"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(async () => {
        if (!args.text && !args.card) {
          throw new FeishuError("text 和 card 至少提供一个。", { kind: "config" });
        }
        if (args.text && args.card) {
          throw new FeishuError("text 和 card 只能提供一个。", { kind: "config" });
        }
        if (!options.enableWrite) {
          throw new FeishuError("写操作未启用：设置 FEISHU_ENABLE_WRITE=1 后重启 MCP server。", {
            kind: "config",
          });
        }

        const msgType = args.text ? "text" : "interactive";
        const receiveIdType = args.receiveIdType ?? "open_id";
        const { confirm, previewId, ...fields } = args;
        const checked = previews.check({ confirm, previewId }, "send_message", "tenant", fields);
        if (checked) {
          return {
            ...checked,
            receiveId: args.receiveId,
            receiveIdType,
            msgType,
            preview: args.text ?? args.card,
          };
        }

        const content =
          msgType === "text" ? JSON.stringify({ text: args.text }) : JSON.stringify(args.card);
        const sent = await client.im.sendMessage({
          receiveId: args.receiveId,
          receiveIdType,
          msgType,
          content,
          uuid: args.uuid ?? previewId,
        });
        return { ...sent, operationId: previewId };
      }),
  );

  server.registerTool(
    "feishu_reply_message",
    {
      title: "回复飞书消息",
      description:
        "以机器人身份回复指定消息，可回复到话题内。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        messageId: z.string().describe("要回复的消息 message_id"),
        text: z
          .string()
          .refine((s) => s.trim().length > 0)
          .optional()
          .describe("文本内容；与 card 二选一"),
        card: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("飞书卡片 JSON；与 text 二选一"),
        replyInThread: z.boolean().optional().describe("是否回复到话题内"),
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
        if (!args.text && !args.card) {
          throw new FeishuError("text 和 card 至少提供一个。", { kind: "config" });
        }
        if (args.text && args.card) {
          throw new FeishuError("text 和 card 只能提供一个。", { kind: "config" });
        }

        const msgType = args.text ? "text" : "interactive";
        const content =
          msgType === "text" ? JSON.stringify({ text: args.text }) : JSON.stringify(args.card);
        return writeGate(
          args,
          "reply_message",
          {
            messageId: args.messageId,
            msgType,
            content: args.text ?? args.card,
            replyInThread: args.replyInThread,
          },
          () =>
            client.im.replyMessage({
              messageId: args.messageId,
              msgType,
              content,
              replyInThread: args.replyInThread,
            }),
        );
      }),
  );
}
