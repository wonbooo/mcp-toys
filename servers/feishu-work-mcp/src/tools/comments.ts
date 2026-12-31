import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { FeishuClient } from "feishu-client";
import { z } from "zod";
import { runTool, type WriteGate } from "../operations.ts";
export function registerComments(server: McpServer, client: FeishuClient, writeGate: WriteGate) {
  server.registerTool(
    "feishu_list_comments",
    {
      title: "读取飞书云文档评论",
      description:
        "分页读取云文档的评论和回复。isWhole 区分全文评论/局部评论，isSolved 过滤是否已解决。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        fileToken: z.string().describe("云文档 token"),
        fileType: z.enum(["doc", "docx", "sheet", "file", "slides"]).describe("云文档类型"),
        isWhole: z.boolean().optional().describe("只看全文评论或只看局部评论；不传返回全部"),
        isSolved: z.boolean().optional().describe("按是否已解决过滤"),
        limit: z.number().int().min(1).max(100).optional().describe("返回评论数，默认 50"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.comments.list({
          fileToken: args.fileToken,
          fileType: args.fileType,
          isWhole: args.isWhole,
          isSolved: args.isSolved,
          limit: args.limit,
          pageToken: args.pageToken,
        }),
      ),
  );

  server.registerTool(
    "feishu_create_comment",
    {
      title: "添加飞书全文评论",
      description:
        "在 doc/docx 文档中添加一条全文评论（不支持局部评论）。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        fileToken: z.string().describe("doc/docx 文档 token"),
        fileType: z.enum(["doc", "docx"]).describe("文档类型"),
        text: z.string().min(1).max(10_000).describe("评论内容（纯文本）"),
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
          "create_comment",
          {
            fileToken: args.fileToken,
            fileType: args.fileType,
            textPreview: args.text.slice(0, 500),
          },
          () =>
            client.comments.create({
              fileToken: args.fileToken,
              fileType: args.fileType,
              text: args.text,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_reply_comment",
    {
      title: "回复飞书云文档评论",
      description:
        "回复某条云文档评论。飞书不支持回复全文评论（错误码 1069302），只对局部评论有效。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        fileToken: z.string().describe("云文档 token"),
        fileType: z.enum(["doc", "docx", "sheet", "file", "slides"]).describe("云文档类型"),
        commentId: z.string().describe("评论 comment_id，可用 feishu_list_comments 获取"),
        text: z.string().min(1).max(10_000).describe("回复内容（纯文本）"),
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
          "reply_comment",
          {
            fileToken: args.fileToken,
            fileType: args.fileType,
            commentId: args.commentId,
            textPreview: args.text.slice(0, 500),
          },
          () =>
            client.comments.reply({
              fileToken: args.fileToken,
              fileType: args.fileType,
              commentId: args.commentId,
              text: args.text,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_resolve_comment",
    {
      title: "解决或恢复飞书评论",
      description:
        "把评论标记为已解决，或传 isSolved=false 恢复。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        fileToken: z.string().describe("云文档 token"),
        fileType: z.enum(["doc", "docx", "sheet", "file", "slides"]).describe("云文档类型"),
        commentId: z.string().describe("评论 comment_id"),
        isSolved: z.boolean().optional().describe("true 标记已解决，false 恢复，默认 true"),
        previewId: z.string().optional().describe("执行时传入本次预览返回的 previewId"),
        confirm: z
          .boolean()
          .optional()
          .describe("写操作必须为 true 才执行；省略或 false 时返回 dry-run 预览"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) => {
      const isSolved = args.isSolved ?? true;
      return runTool(() =>
        writeGate(
          args,
          "resolve_comment",
          {
            fileToken: args.fileToken,
            fileType: args.fileType,
            commentId: args.commentId,
            isSolved,
          },
          () =>
            client.comments.setSolved({
              fileToken: args.fileToken,
              fileType: args.fileType,
              commentId: args.commentId,
              isSolved,
            }),
        ),
      );
    },
  );
}
