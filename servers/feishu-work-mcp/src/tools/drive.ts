import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { FeishuClient } from "feishu-client";
import { z } from "zod";
import { runTool, type WriteGate } from "../operations.ts";
export function registerDrive(server: McpServer, client: FeishuClient, writeGate: WriteGate) {
  server.registerTool(
    "feishu_list_drive_files",
    {
      title: "浏览飞书云空间",
      description:
        "列出云空间文件夹中的文件和文件夹。folderToken 不传时列出根目录；返回的 token 可用于后续读取文档/表格。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        folderToken: z.string().optional().describe("文件夹 token；不传为根目录"),
        limit: z.number().int().min(1).max(200).optional().describe("返回条数，默认 100"),
        orderBy: z
          .enum(["EditedTime", "CreatedTime"])
          .optional()
          .describe("排序字段，默认 EditedTime"),
        direction: z.enum(["ASC", "DESC"]).optional().describe("排序方向，默认 DESC"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.drive.listFiles({
          folderToken: args.folderToken,
          limit: args.limit,
          orderBy: args.orderBy,
          direction: args.direction,
          pageToken: args.pageToken,
        }),
      ),
  );

  server.registerTool(
    "feishu_upload_drive_file",
    {
      title: "上传文件到飞书云空间",
      description:
        "把本机文件上传到飞书云空间文件夹，单文件不超过 20 MB。folderToken 不传时上传到根目录。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        filePath: z.string().describe("本机文件路径，支持绝对路径或相对当前工作目录的路径"),
        fileName: z.string().optional().describe("云端文件名；不传使用本机文件名"),
        folderToken: z.string().optional().describe("目标文件夹 token；不传为根目录"),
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
          "upload_drive_file",
          {
            filePath: args.filePath,
            fileName: args.fileName,
            folderToken: args.folderToken,
          },
          () =>
            client.drive.uploadFile({
              filePath: args.filePath,
              fileName: args.fileName,
              folderToken: args.folderToken,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_download_drive_file",
    {
      title: "下载飞书云空间文件",
      description:
        "下载云空间普通文件。在线文档请先导出。覆盖已有文件须 overwrite=true 并预览确认。新建文件时显式传 confirm=false 可预览，省略 confirm 时直接新建。",
      inputSchema: {
        fileToken: z.string().describe("文件 token，可用 feishu_list_drive_files 获取"),
        outputPath: z.string().describe("本机保存路径"),
        confirm: z.boolean().optional(),
        previewId: z.string().optional(),
        overwrite: z.boolean().optional().describe("是否覆盖已存在的文件，默认 false"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        args.overwrite || args.confirm !== undefined || args.previewId !== undefined
          ? writeGate(
              args,
              "download_file",
              {
                outputPath: args.outputPath,
                fileToken: args.fileToken,
                overwrite: !!args.overwrite,
              },
              ({ expectedTarget }) => client.drive.downloadFile({ ...args, expectedTarget }),
            )
          : client.drive.downloadFile(args),
      ),
  );

  server.registerTool(
    "feishu_create_drive_folder",
    {
      title: "新建飞书云空间文件夹",
      description:
        "在云空间指定文件夹中新建空文件夹。folderToken 不传时建在根目录。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        name: z.string().min(1).max(256).describe("文件夹名称，最长 256 字节"),
        folderToken: z.string().optional().describe("父文件夹 token；不传为根目录"),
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
          "create_drive_folder",
          { name: args.name, folderToken: args.folderToken },
          () =>
            client.drive.createFolder({
              name: args.name,
              folderToken: args.folderToken,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_move_drive_file",
    {
      title: "移动飞书云空间文件",
      description:
        "把文件或文件夹移动到另一个云空间文件夹。type 必须和实际类型一致。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        fileToken: z.string().describe("要移动的文件或文件夹 token"),
        type: z
          .enum(["file", "docx", "bitable", "doc", "sheet", "mindnote", "folder", "slides"])
          .describe("文件类型，必须与实际类型一致"),
        folderToken: z.string().describe("目标文件夹 token"),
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
          "move_drive_file",
          { fileToken: args.fileToken, type: args.type, folderToken: args.folderToken },
          () =>
            client.drive.moveFile({
              fileToken: args.fileToken,
              type: args.type,
              folderToken: args.folderToken,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_delete_drive_file",
    {
      title: "删除飞书云空间文件",
      description:
        "删除云空间中的文件或文件夹，删除后进入回收站。type 必须和实际类型一致。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        fileToken: z.string().describe("要删除的文件或文件夹 token"),
        type: z
          .enum([
            "file",
            "docx",
            "bitable",
            "folder",
            "doc",
            "sheet",
            "mindnote",
            "shortcut",
            "slides",
          ])
          .describe("文件类型，必须与实际类型一致"),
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
        writeGate(args, "delete_drive_file", { fileToken: args.fileToken, type: args.type }, () =>
          client.drive.deleteFile({ fileToken: args.fileToken, type: args.type }),
        ),
      ),
  );

  server.registerTool(
    "feishu_subscribe_drive_events",
    {
      title: "订阅飞书云文档事件",
      description:
        "订阅云文档的变更事件。subscription 只是打开订阅开关；真正接收事件还需要在飞书开发者后台配置事件请求地址（stdio MCP server 本身收不到推送）。fileType=folder 时 eventType 必须是 file.created_in_folder_v1，其他类型不要传 eventType。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        fileToken: z.string().describe("云文档 token"),
        fileType: z
          .enum(["doc", "docx", "sheet", "bitable", "file", "folder", "slides"])
          .describe("云文档类型"),
        eventType: z
          .string()
          .optional()
          .describe("事件类型；只有 fileType=folder 时传 file.created_in_folder_v1"),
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
          "subscribe_drive_events",
          {
            fileToken: args.fileToken,
            fileType: args.fileType,
            eventType: args.eventType,
          },
          async () => {
            await client.drive.subscribeFileEvents({
              fileToken: args.fileToken,
              fileType: args.fileType,
              eventType: args.eventType,
            });
            return {
              subscribed: true,
              fileToken: args.fileToken,
              fileType: args.fileType,
              eventType: args.eventType,
            };
          },
        ),
      ),
  );

  server.registerTool(
    "feishu_get_drive_event_subscription",
    {
      title: "查询飞书云文档事件订阅",
      description: "查询指定云文档是否已订阅变更事件。",
      inputSchema: {
        fileToken: z.string().describe("云文档 token"),
        fileType: z
          .enum(["doc", "docx", "sheet", "bitable", "file", "folder", "slides"])
          .describe("云文档类型"),
        eventType: z
          .string()
          .optional()
          .describe("事件类型；只有 fileType=folder 时传 file.created_in_folder_v1"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.drive.getFileEventSubscription({
          fileToken: args.fileToken,
          fileType: args.fileType,
          eventType: args.eventType,
        }),
      ),
  );

  server.registerTool(
    "feishu_unsubscribe_drive_events",
    {
      title: "取消订阅飞书云文档事件",
      description:
        "取消云文档的变更事件订阅。参数规则和 feishu_subscribe_drive_events 相同。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        fileToken: z.string().describe("云文档 token"),
        fileType: z
          .enum(["doc", "docx", "sheet", "bitable", "file", "folder", "slides"])
          .describe("云文档类型"),
        eventType: z
          .string()
          .optional()
          .describe("事件类型；只有 fileType=folder 时传 file.created_in_folder_v1"),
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
          "unsubscribe_drive_events",
          {
            fileToken: args.fileToken,
            fileType: args.fileType,
            eventType: args.eventType,
          },
          async () => {
            await client.drive.unsubscribeFileEvents({
              fileToken: args.fileToken,
              fileType: args.fileType,
              eventType: args.eventType,
            });
            return {
              subscribed: false,
              fileToken: args.fileToken,
              fileType: args.fileType,
              eventType: args.eventType,
            };
          },
        ),
      ),
  );
}
