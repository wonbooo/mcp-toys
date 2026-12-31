import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  type BitableFilter,
  type BitableSort,
  type FeishuClient,
  FeishuError,
  type SheetValueRange,
} from "feishu-client";
import { z } from "zod";
import { runTool, type WriteGate } from "../operations.ts";
export function registerTables(server: McpServer, client: FeishuClient, writeGate: WriteGate) {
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
    "feishu_bitable_create_record",
    {
      title: "新增多维表格记录",
      description:
        "在多维表格数据表中新增一条记录。字段值格式按飞书字段类型填写（日期用毫秒时间戳，人员用 open_id）。需要 FEISHU_ENABLE_WRITE=1；confirm 不为 true 时只返回 dry-run 预览。",
      inputSchema: {
        appToken: z.string().describe("多维表格 app_token 或 /base/<token> 链接"),
        tableId: z.string().describe("数据表 table_id"),
        fields: z.record(z.string(), z.unknown()).describe("字段名到字段值的映射"),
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
