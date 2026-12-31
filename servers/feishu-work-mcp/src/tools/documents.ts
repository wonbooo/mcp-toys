import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { FeishuClient } from "feishu-client";
import { z } from "zod";
import { runTool, type WriteGate } from "../operations.ts";
export function registerDocuments(server: McpServer, client: FeishuClient, writeGate: WriteGate) {
  server.registerTool(
    "feishu_read_doc",
    {
      title: "读取飞书文档",
      description:
        "读取 docx 文档的纯文本正文和标题。支持 docx token、wiki token 或飞书文档链接；wiki 节点会自动解析。",
      inputSchema: {
        document: z.string().describe("docx token、wiki token 或飞书文档链接"),
        maxChars: z
          .number()
          .int()
          .min(1_000)
          .max(200_000)
          .optional()
          .describe("正文最多返回多少字符，默认 50000"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(async () => {
        const document = await client.docs.readDocument(args.document);
        const maxChars = args.maxChars ?? 50_000;
        const truncated = document.content.length > maxChars;
        return {
          ...document,
          content: truncated
            ? `${document.content.slice(0, maxChars)}\n\n[内容已截断，共 ${document.content.length} 字符]`
            : document.content,
          truncated,
        };
      }),
  );

  server.registerTool(
    "feishu_wiki_search",
    {
      title: "搜索飞书知识库",
      description:
        "按关键词搜索 Wiki 节点，返回 nodeToken/objToken/title 等。只支持用户身份，需要先在 feishu-client 包里完成 OAuth 登录。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        query: z.string().min(1).describe("搜索关键词"),
        spaceId: z.string().optional().describe("限定知识空间 ID"),
        nodeId: z.string().optional().describe("限定某个 wiki 节点及其子节点"),
        limit: z.number().int().min(1).max(100).optional().describe("返回条数，默认 20"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.docs.searchWiki({
          query: args.query,
          spaceId: args.spaceId,
          nodeId: args.nodeId,
          limit: args.limit,
          pageToken: args.pageToken,
        }),
      ),
  );

  server.registerTool(
    "feishu_append_doc",
    {
      title: "追加飞书文档内容",
      description:
        "把 Markdown 转换成文档块并追加到 docx 文档末尾。document 支持 docx token、wiki token 或链接。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        document: z.string().describe("docx token、wiki token 或飞书文档链接"),
        markdown: z.string().min(1).max(100_000).describe("要追加的 Markdown 内容"),
        index: z.number().int().min(0).optional().describe("插入位置；不传则追加到末尾"),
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
          "append_doc",
          {
            document: args.document,
            markdownChars: args.markdown.length,
            index: args.index,
          },
          () =>
            client.docs.appendMarkdown({
              document: args.document,
              markdown: args.markdown,
              index: args.index,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_create_doc",
    {
      title: "创建飞书文档",
      description:
        "新建 docx 文档，可同时把 Markdown 写入正文。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        title: z.string().min(1).max(800).describe("文档标题"),
        markdown: z.string().max(100_000).optional().describe("正文 Markdown"),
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
          "create_doc",
          {
            title: args.title,
            markdownChars: args.markdown?.length ?? 0,
            folderToken: args.folderToken,
          },
          () =>
            client.docs.createDocumentWithMarkdown({
              title: args.title,
              markdown: args.markdown,
              folderToken: args.folderToken,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_search_docs",
    {
      title: "搜索飞书云文档",
      description:
        "按关键词搜索云文档，返回 docsToken/docsType/title。只支持用户身份，需要先在 feishu-client 包里完成 OAuth 登录。结果里的 nextOffset 可作为下一次 offset 继续翻页。",
      inputSchema: {
        query: z.string().min(1).describe("搜索关键词"),
        count: z.number().int().min(1).max(50).optional().describe("返回条数，默认 20"),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("偏移量，默认 0；offset + count 必须小于 200"),
        ownerIds: z.array(z.string()).optional().describe("按文件所有者 open_id 过滤"),
        chatIds: z.array(z.string()).optional().describe("按文件所在群 chat_id 过滤"),
        docsTypes: z
          .array(z.enum(["doc", "sheet", "slides", "bitable", "mindnote", "file", "wiki"]))
          .optional()
          .describe("文档类型过滤；doc 同时包含旧版 doc 和新版 docx；不传搜索全部"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.docs.searchDocuments({
          query: args.query,
          count: args.count,
          offset: args.offset,
          ownerIds: args.ownerIds,
          chatIds: args.chatIds,
          docsTypes: args.docsTypes,
        }),
      ),
  );

  server.registerTool(
    "feishu_list_doc_blocks",
    {
      title: "读取飞书文档块",
      description:
        "以结构化块的形式读取 docx 文档内容，用于定位 blockId、检查标题/列表/表格等结构。块数据可能很大，建议配合 limit 使用。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        document: z.string().describe("docx token、wiki token 或飞书文档链接"),
        limit: z.number().int().min(1).max(500).optional().describe("返回块数，默认 100"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
        revisionId: z.number().int().optional().describe("文档版本号；不传为最新版本"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.docs.listBlocks({
          document: args.document,
          limit: args.limit,
          pageToken: args.pageToken,
          revisionId: args.revisionId,
        }),
      ),
  );

  server.registerTool(
    "feishu_update_doc_block",
    {
      title: "更新飞书文档块文字",
      description:
        "覆盖指定文本类块的文字内容。只支持文本、标题、列表、引用、代码、待办等文本块；会清掉块内原有富文本样式。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        document: z.string().describe("docx token、wiki token 或飞书文档链接"),
        blockId: z.string().describe("要更新的块 ID，可用 feishu_list_doc_blocks 获取"),
        text: z.string().min(1).max(100_000).describe("新的纯文本内容"),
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
          "update_doc_block",
          {
            document: args.document,
            blockId: args.blockId,
            textChars: args.text.length,
            textPreview: args.text.slice(0, 500),
          },
          () =>
            client.docs.updateBlockText({
              document: args.document,
              blockId: args.blockId,
              text: args.text,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_delete_doc_block",
    {
      title: "删除飞书文档块",
      description:
        "删除 docx 文档中的一个块。会自动查找块的父块和位置；不能删除文档根块。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        document: z.string().describe("docx token、wiki token 或飞书文档链接"),
        blockId: z.string().describe("要删除的块 ID，可用 feishu_list_doc_blocks 获取"),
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
          "delete_doc_block",
          { document: args.document, blockId: args.blockId },
          ({ revisionId, operationId }) =>
            client.docs.deleteBlock({
              revisionId,
              clientToken: operationId,
              document: args.document,
              blockId: args.blockId,
            }),
        ),
      ),
  );
}
