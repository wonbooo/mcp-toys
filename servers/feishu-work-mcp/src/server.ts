import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  type BitableFilter,
  type BitableSort,
  type FeishuClient,
  FeishuError,
  type SheetValueRange,
} from "feishu-client";
import { z } from "zod";

export interface ServerOptions {
  enableWrite: boolean;
}

export function createServer(client: FeishuClient, options: ServerOptions): McpServer {
  const server = new McpServer({ name: "feishu", version: "0.1.0" });
  registerTools(server, client, options);
  return server;
}

function registerTools(server: McpServer, client: FeishuClient, options: ServerOptions): void {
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
        text: z.string().optional().describe("文本内容；与 card 二选一"),
        card: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("飞书卡片 JSON；与 text 二选一"),
        uuid: z.string().optional().describe("去重 uuid，可选"),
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
        if (args.confirm !== true) {
          return {
            dryRun: true,
            receiveId: args.receiveId,
            receiveIdType,
            msgType,
            preview: args.text ?? args.card,
            hint: "确认无误后传 confirm=true 执行",
          };
        }

        const content =
          msgType === "text" ? JSON.stringify({ text: args.text }) : JSON.stringify(args.card);
        return client.im.sendMessage({
          receiveId: args.receiveId,
          receiveIdType,
          msgType,
          content,
          uuid: args.uuid,
        });
      }),
  );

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
    "feishu_bitable_list_tables",
    {
      title: "多维表格数据表列表",
      description:
        "列出多维表格（Base）里的数据表，返回 tableId。appToken 可以传 token 或 /base/<token> 链接。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        appToken: z.string().describe("多维表格 app_token 或 /base/<token> 链接"),
        limit: z.number().int().min(1).max(200).optional().describe("返回条数，默认 100"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() => client.bitable.listTables(args.appToken, args.limit, args.pageToken)),
  );

  server.registerTool(
    "feishu_bitable_search_records",
    {
      title: "搜索多维表格记录",
      description:
        "按条件搜索多维表格记录。filter 使用飞书记录筛选 DSL；不传 filter 时返回前若干条记录。结果里的 nextPageToken 可传回 pageToken 继续翻页。",
      inputSchema: {
        appToken: z.string().describe("多维表格 app_token 或 /base/<token> 链接"),
        tableId: z.string().describe("数据表 table_id，可用 feishu_bitable_list_tables 获取"),
        filter: z
          .object({
            conjunction: z.enum(["and", "or"]).optional().describe("条件关系，默认 and"),
            conditions: z
              .array(
                z.object({
                  field_name: z.string().describe("字段名"),
                  operator: z
                    .enum([
                      "is",
                      "isNot",
                      "contains",
                      "doesNotContain",
                      "isEmpty",
                      "isNotEmpty",
                      "isGreater",
                      "isGreaterEqual",
                      "isLess",
                      "isLessEqual",
                    ])
                    .describe("比较符"),
                  value: z
                    .array(z.string())
                    .optional()
                    .describe("比较值；isEmpty/isNotEmpty 不需要"),
                }),
              )
              .optional(),
          })
          .optional()
          .describe("飞书记录筛选条件"),
        sort: z
          .array(
            z.object({
              field_name: z.string(),
              desc: z.boolean().optional().describe("是否降序"),
            }),
          )
          .optional()
          .describe("排序规则"),
        fieldNames: z.array(z.string()).optional().describe("只返回这些字段"),
        viewId: z.string().optional().describe("按视图过滤"),
        limit: z.number().int().min(1).max(500).optional().describe("返回条数，默认 100"),
        pageToken: z.string().optional().describe("上一页返回的 nextPageToken；不传从第一页开始"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.bitable.searchRecords({
          appToken: args.appToken,
          tableId: args.tableId,
          filter: args.filter as BitableFilter | undefined,
          sort: args.sort as BitableSort[] | undefined,
          fieldNames: args.fieldNames,
          viewId: args.viewId,
          limit: args.limit,
          pageToken: args.pageToken,
        }),
      ),
  );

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
        summary: z.string().min(1).max(3000).describe("任务标题"),
        description: z.string().max(3000).optional().describe("任务描述"),
        due: z
          .union([z.string(), z.number()])
          .optional()
          .describe("截止时间，ISO 时间或 epoch（秒/毫秒）"),
        isAllDay: z.boolean().optional().describe("截止时间是否只精确到日期"),
        assignees: z.array(z.string()).max(50).optional().describe("负责人 open_id 列表"),
        followers: z.array(z.string()).max(50).optional().describe("关注人 open_id 列表"),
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
          options,
          args.confirm,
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
        writeGate(
          options,
          args.confirm,
          "complete_task",
          { taskGuid: args.taskGuid, completed },
          () => client.task.setTaskCompleted(args.taskGuid, completed),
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
        summary: z.string().min(1).describe("日程标题"),
        description: z.string().optional().describe("日程描述，支持 HTML"),
        startTime: z.union([z.string(), z.number()]).describe("开始时间，ISO 或 epoch（秒/毫秒）"),
        endTime: z.union([z.string(), z.number()]).describe("结束时间，ISO 或 epoch（秒/毫秒）"),
        timezone: z.string().optional().describe("IANA 时区，默认 Asia/Shanghai"),
        location: z.string().optional().describe("地点名称"),
        attendees: z.array(z.string()).max(100).optional().describe("参与人 open_id 列表"),
        visibility: z
          .enum(["default", "public", "private"])
          .optional()
          .describe("公开范围，默认 default"),
        freeBusyStatus: z.enum(["busy", "free"]).optional().describe("忙闲状态，默认 busy"),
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
          options,
          args.confirm,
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

  server.registerTool(
    "feishu_read_sheet",
    {
      title: "读取电子表格",
      description:
        "读取飞书电子表格指定区域的值。spreadsheet 可以传 token 或 /sheets/<token> 链接；range 形如 Sheet1!A1:D10，链接带 ?sheet= 时可省略 sheet 前缀。返回前会按 maxRows/maxChars 截断，truncated 表示是否还有数据未返回。",
      inputSchema: {
        spreadsheet: z.string().describe("电子表格 token 或飞书表格链接"),
        range: z.string().describe("读取区域，例如 Sheet1!A1:D10 或 A1:D10"),
        valueRenderOption: z
          .enum(["ToString", "Formula", "FormattedValue", "UnformattedValue"])
          .optional()
          .describe("取值方式，默认 FormattedValue"),
        maxRows: z.number().int().min(1).max(2000).optional().describe("最多返回多少行，默认 500"),
        maxChars: z
          .number()
          .int()
          .min(1000)
          .max(200_000)
          .optional()
          .describe("values 的 JSON 字符预算，默认 50000"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(async () => {
        const result = await client.sheets.readValues({
          spreadsheet: args.spreadsheet,
          range: args.range,
          valueRenderOption: args.valueRenderOption,
        });
        return truncateSheetValues(result, args.maxRows ?? 500, args.maxChars ?? 50_000);
      }),
  );

  server.registerTool(
    "feishu_write_sheet",
    {
      title: "写入电子表格",
      description:
        "把二维数组写入电子表格指定区域。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        spreadsheet: z.string().describe("电子表格 token 或飞书表格链接"),
        range: z.string().describe("写入区域，例如 Sheet1!A1:D10 或 A1:D10"),
        values: z
          .array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])))
          .min(1)
          .describe("二维数组，每行长度尽量一致"),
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
          options,
          args.confirm,
          "write_sheet",
          {
            spreadsheet: args.spreadsheet,
            range: args.range,
            rows: args.values.length,
            columns: Math.max(...args.values.map((row) => row.length)),
            values: args.values,
          },
          () =>
            client.sheets.writeValues({
              spreadsheet: args.spreadsheet,
              range: args.range,
              values: args.values,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_list_sheets",
    {
      title: "电子表格工作表列表",
      description:
        "列出电子表格里的工作表，返回 sheetId、标题和行列数。拿到 sheetId 后可拼 range，例如 <sheetId>!A1:D10。",
      inputSchema: {
        spreadsheet: z.string().describe("电子表格 token 或飞书表格链接"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => runTool(() => client.sheets.listSheets({ spreadsheet: args.spreadsheet })),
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
          options,
          args.confirm,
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
          options,
          args.confirm,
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
          options,
          args.confirm,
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
          options,
          args.confirm,
          "delete_doc_block",
          { document: args.document, blockId: args.blockId },
          () =>
            client.docs.deleteBlock({
              document: args.document,
              blockId: args.blockId,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_reply_message",
    {
      title: "回复飞书消息",
      description:
        "以机器人身份回复指定消息，可回复到话题内。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        messageId: z.string().describe("要回复的消息 message_id"),
        text: z.string().optional().describe("文本内容；与 card 二选一"),
        card: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("飞书卡片 JSON；与 text 二选一"),
        replyInThread: z.boolean().optional().describe("是否回复到话题内"),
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
          options,
          args.confirm,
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

  server.registerTool(
    "feishu_bitable_create_record",
    {
      title: "新增多维表格记录",
      description:
        "在多维表格数据表中新增一条记录。字段值格式按飞书字段类型填写（日期用毫秒时间戳，人员用 open_id）。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        appToken: z.string().describe("多维表格 app_token 或 /base/<token> 链接"),
        tableId: z.string().describe("数据表 table_id"),
        fields: z.record(z.string(), z.unknown()).describe("字段名到字段值的映射"),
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
          options,
          args.confirm,
          "bitable_create_record",
          { appToken: args.appToken, tableId: args.tableId, fields: args.fields },
          () =>
            client.bitable.createRecord({
              appToken: args.appToken,
              tableId: args.tableId,
              fields: args.fields,
            }),
        ),
      ),
  );

  server.registerTool(
    "feishu_bitable_update_record",
    {
      title: "更新多维表格记录",
      description:
        "按 record_id 更新多维表格记录，只修改传入的字段。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        appToken: z.string().describe("多维表格 app_token 或 /base/<token> 链接"),
        tableId: z.string().describe("数据表 table_id"),
        recordId: z.string().describe("记录 record_id"),
        fields: z.record(z.string(), z.unknown()).describe("要更新的字段映射"),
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
          options,
          args.confirm,
          "bitable_update_record",
          {
            appToken: args.appToken,
            tableId: args.tableId,
            recordId: args.recordId,
            fields: args.fields,
          },
          () =>
            client.bitable.updateRecord({
              appToken: args.appToken,
              tableId: args.tableId,
              recordId: args.recordId,
              fields: args.fields,
            }),
        ),
      ),
  );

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
          options,
          args.confirm,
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
        "把云空间里的普通文件下载到本机路径。只支持文件类型，不支持 docx、sheet、bitable 等在线文档；默认不覆盖已存在文件，overwrite=true 才覆盖。",
      inputSchema: {
        fileToken: z.string().describe("文件 token，可用 feishu_list_drive_files 获取"),
        outputPath: z.string().describe("本机保存路径"),
        overwrite: z.boolean().optional().describe("是否覆盖已存在的文件，默认 false"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async (args) =>
      runTool(() =>
        client.drive.downloadFile({
          fileToken: args.fileToken,
          outputPath: args.outputPath,
          overwrite: args.overwrite,
        }),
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
          options,
          args.confirm,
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
          options,
          args.confirm,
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
          options,
          args.confirm,
          "delete_drive_file",
          { fileToken: args.fileToken, type: args.type },
          () => client.drive.deleteFile({ fileToken: args.fileToken, type: args.type }),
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
          options,
          args.confirm,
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
          options,
          args.confirm,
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
          options,
          args.confirm,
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
          options,
          args.confirm,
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
          options,
          args.confirm,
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

interface WriteDryRun {
  dryRun: true;
  action: string;
  preview: unknown;
  hint: string;
}

async function writeGate<T>(
  options: ServerOptions,
  confirm: boolean | undefined,
  action: string,
  preview: unknown,
  run: () => Promise<T>,
): Promise<T | WriteDryRun> {
  if (!options.enableWrite) {
    throw new FeishuError("写操作未启用：设置 FEISHU_ENABLE_WRITE=1 后重启 MCP server。", {
      kind: "config",
    });
  }
  if (confirm !== true) {
    return {
      dryRun: true,
      action,
      preview,
      hint: "确认无误后传 confirm=true 执行",
    };
  }
  return run();
}

function truncateSheetValues(
  result: SheetValueRange,
  maxRows: number,
  maxChars: number,
): SheetValueRange & {
  totalRows: number;
  returnedRows: number;
  truncated: boolean;
  hint?: string;
} {
  const totalRows = result.values.length;
  const rowLimited = result.values.slice(0, maxRows);
  let truncated = totalRows > rowLimited.length;
  const kept: unknown[][] = [];
  let used = 0;

  for (const row of rowLimited) {
    const size = JSON.stringify(row)?.length ?? 0;
    if (kept.length === 0 && size > maxChars) {
      throw new FeishuError(
        `第一行约 ${size} 个字符，超过 maxChars=${maxChars}。请缩小 range 或提高 maxChars。`,
        { kind: "config" },
      );
    }
    if (used + size > maxChars) {
      truncated = true;
      break;
    }
    kept.push(row);
    used += size;
  }
  if (kept.length < rowLimited.length) truncated = true;

  return {
    ...result,
    values: kept,
    totalRows,
    returnedRows: kept.length,
    truncated,
    ...(truncated
      ? { hint: "只返回了部分数据；请缩小 range、分段读取，或提高 maxRows/maxChars。" }
      : {}),
  };
}

async function runTool(action: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const result = await action();
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    return {
      isError: true,
      content: [{ type: "text", text: formatError(error) }],
    };
  }
}

function formatError(error: unknown): string {
  if (error instanceof FeishuError) {
    const parts = [`飞书请求失败：${error.message}`];
    if (error.code !== undefined) parts.push(`code=${error.code}`);
    if (error.logId) parts.push(`log_id=${error.logId}`);
    return parts.join("；");
  }
  if (error instanceof Error) return `内部错误：${error.message}`;
  return `内部错误：${String(error)}`;
}
