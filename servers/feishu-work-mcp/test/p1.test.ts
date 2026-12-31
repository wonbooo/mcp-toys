import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { FeishuClient, type FeishuClientConfig } from "feishu-client";
import { createServer } from "../src/server.ts";
import { call } from "./confirmed.ts";
import { type Route, startMock } from "./mock.ts";

let taskCreateBody: Record<string, unknown> | undefined;
let taskPatchBody: Record<string, unknown> | undefined;
let eventCreateBody: Record<string, unknown> | undefined;
let attendeeBody: Record<string, unknown> | undefined;
let freebusyBody: Record<string, unknown> | undefined;
let sheetWriteBody: Record<string, unknown> | undefined;
let wikiSearchBody: Record<string, unknown> | undefined;
let convertBody: Record<string, unknown> | undefined;
let descendantBody: Record<string, unknown> | undefined;
let docCreateBody: Record<string, unknown> | undefined;
let bitableCreateBody: Record<string, unknown> | undefined;
let bitableUpdateBody: Record<string, unknown> | undefined;
let replyBody: Record<string, unknown> | undefined;
let driveQuery: URLSearchParams | undefined;

function resetCaptures(): void {
  taskCreateBody = undefined;
  taskPatchBody = undefined;
  eventCreateBody = undefined;
  attendeeBody = undefined;
  freebusyBody = undefined;
  sheetWriteBody = undefined;
  wikiSearchBody = undefined;
  convertBody = undefined;
  descendantBody = undefined;
  docCreateBody = undefined;
  bitableCreateBody = undefined;
  bitableUpdateBody = undefined;
  replyBody = undefined;
  driveQuery = undefined;
}

const routes = new Map<string, Route>([
  [
    "/open-apis/auth/v3/tenant_access_token/internal",
    () =>
      Response.json({
        code: 0,
        msg: "ok",
        tenant_access_token: "t-test",
        expire: 7200,
      }),
  ],
  [
    "/open-apis/authen/v1/user_info",
    () => Response.json({ code: 0, data: { open_id: "ou_self", name: "王伟鹏" } }),
  ],
  [
    "/open-apis/task/v2/tasks",
    async (_url, request) => {
      if (request.method === "GET") {
        return Response.json({
          code: 0,
          data: {
            items: [
              {
                guid: "t1",
                summary: "写周报",
                due: { timestamp: "1760000000000", is_all_day: false },
                completed_at: "0",
                members: [{ id: "ou_1", role: "assignee", name: "王伟鹏" }],
                url: "https://example.feishu.cn/task/t1",
              },
            ],
            has_more: false,
          },
        });
      }

      taskCreateBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          task: {
            guid: "t-new",
            summary: "新任务",
            completed_at: "0",
            created_at: "1760000000000",
          },
        },
      });
    },
  ],
  [
    "/open-apis/task/v2/tasks/t1",
    async (_url, request) => {
      taskPatchBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          task: {
            guid: "t1",
            summary: "写周报",
            completed_at: "1760000009000",
            status: "done",
          },
        },
      });
    },
  ],
  [
    "/open-apis/calendar/v4/calendars/primary",
    () =>
      Response.json({
        code: 0,
        data: { calendars: [{ calendar: { calendar_id: "cal_1" } }] },
      }),
  ],
  [
    "/open-apis/calendar/v4/calendars/cal_1/events",
    async (_url, request) => {
      if (request.method === "GET") {
        return Response.json({
          code: 0,
          data: {
            items: [
              {
                event_id: "ev_1",
                summary: "周会",
                start_time: { timestamp: "1760000000", timezone: "Asia/Shanghai" },
                end_time: { timestamp: "1760003600" },
                location: { name: "会议室 A" },
                status: "confirmed",
              },
            ],
            has_more: false,
          },
        });
      }

      eventCreateBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          event: {
            event_id: "ev_new",
            summary: "评审",
            start_time: { timestamp: "1760000000" },
            end_time: { timestamp: "1760003600" },
          },
        },
      });
    },
  ],
  [
    "/open-apis/calendar/v4/calendars/cal_1/events/ev_new/attendees",
    async (_url, request) => {
      attendeeBody = (await request.json()) as Record<string, unknown>;
      return Response.json({ code: 0, data: {} });
    },
  ],
  [
    "/open-apis/calendar/v4/freebusy/list",
    async (_url, request) => {
      freebusyBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          freebusy_list: [
            {
              start_time: "2026-12-05T02:00:00Z",
              end_time: "2026-12-05T03:00:00Z",
            },
          ],
        },
      });
    },
  ],
  [
    "/open-apis/sheets/v2/spreadsheets/sht1/values/s1!A1:B2",
    () =>
      Response.json({
        code: 0,
        data: {
          spreadsheetToken: "sht1",
          revision: 2,
          valueRange: {
            range: "s1!A1:B2",
            majorDimension: "ROWS",
            values: [
              ["姓名", "分数"],
              ["张三", 95],
            ],
          },
        },
      }),
  ],
  [
    "/open-apis/sheets/v2/spreadsheets/sht1/values",
    async (_url, request) => {
      sheetWriteBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          spreadsheetToken: "sht1",
          updatedRange: "s1!A1:B2",
          updatedRows: 2,
          updatedColumns: 2,
          updatedCells: 4,
          revision: 3,
        },
      });
    },
  ],
  [
    "/open-apis/wiki/v1/nodes/search",
    async (_url, request) => {
      wikiSearchBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          items: [
            {
              node_token: "wik1",
              obj_token: "doc9",
              obj_type: "docx",
              title: "研发规范",
              space_id: "sp1",
              url: "https://example.feishu.cn/wiki/wik1",
            },
          ],
          has_more: false,
        },
      });
    },
  ],
  [
    "/open-apis/docx/v1/documents/blocks/convert",
    async (_url, request) => {
      convertBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          first_level_block_ids: ["tmp1"],
          blocks: [
            {
              block_id: "tmp1",
              block_type: 2,
              parent_id: "parent_tmp",
              text: { elements: [{ text_run: { content: "追加内容" } }] },
            },
          ],
        },
      });
    },
  ],
  [
    "/open-apis/docx/v1/documents/doc1/blocks/doc1/descendant",
    async (_url, request) => {
      descendantBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          document_revision_id: 7,
          block_id_relations: [{ temporary_block_id: "tmp1", block_id: "real1" }],
        },
      });
    },
  ],
  [
    "/open-apis/docx/v1/documents/doc_new/blocks/doc_new/descendant",
    async (_url, request) => {
      descendantBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          document_revision_id: 8,
          block_id_relations: [{ temporary_block_id: "tmp1", block_id: "real1" }],
        },
      });
    },
  ],
  [
    "/open-apis/docx/v1/documents",
    async (_url, request) => {
      docCreateBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          document: {
            document_id: "doc_new",
            title: "新文档",
            revision_id: 1,
          },
        },
      });
    },
  ],
  [
    "/open-apis/bitable/v1/apps/app1/tables/tbl1/records",
    async (_url, request) => {
      bitableCreateBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: { record: { record_id: "rec_new", fields: { 标题: "新记录" } } },
      });
    },
  ],
  [
    "/open-apis/bitable/v1/apps/app1/tables/tbl1/records/rec1",
    async (_url, request) => {
      if (request.method === "GET")
        return Response.json({
          code: 0,
          data: {
            record: {
              record_id: "rec1",
              fields: { 状态: bitableUpdateBody ? "已完成" : "处理中" },
            },
          },
        });
      bitableUpdateBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: { record: { record_id: "rec1", fields: { 状态: "已完成" } } },
      });
    },
  ],
  [
    "/open-apis/im/v1/messages/om_1/reply",
    async (_url, request) => {
      replyBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          message_id: "om_reply",
          chat_id: "oc_9",
          create_time: "1760000002000",
        },
      });
    },
  ],
  [
    "/open-apis/drive/v1/files",
    (url) => {
      driveQuery = url.searchParams;
      return Response.json({
        code: 0,
        data: {
          files: [
            {
              token: "doc1",
              name: "周报",
              type: "docx",
              url: "https://example.feishu.cn/docx/doc1",
              modified_time: "1760000000000",
            },
          ],
          has_more: false,
        },
      });
    },
  ],
]);

test("P1 tools read and write through the mock API", async () => {
  resetCaptures();
  const mock = startMock(routes);
  const config = testConfig(mock.baseUrl);
  const server = createServer(new FeishuClient(config), { enableWrite: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-p1-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tasks = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_my_tasks",
          arguments: { completed: false },
        }),
      ),
    ) as { items: Array<{ taskGuid?: string; summary?: string; due?: string }> };
    expect(tasks.items[0]?.taskGuid).toBe("t1");
    expect(tasks.items[0]?.summary).toBe("写周报");
    expect(tasks.items[0]?.due).toBe("2025-10-09T08:53:20.000Z");

    const createTaskDryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_create_task",
          arguments: { summary: "新任务", due: "2026-12-10T09:00:00+08:00" },
        }),
      ),
    ) as { dryRun?: boolean };
    expect(createTaskDryRun.dryRun).toBe(true);
    expect(taskCreateBody).toBeUndefined();

    const createdTask = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_create_task",
          arguments: {
            summary: "新任务",
            description: "补充说明",
            due: "2026-12-10T09:00:00+08:00",
            assignees: ["ou_1"],
            followers: ["ou_2"],
            confirm: true,
          },
        }),
      ),
    ) as { taskGuid?: string };
    expect(createdTask.taskGuid).toBe("t-new");
    expect(taskCreateBody?.summary).toBe("新任务");
    expect(taskCreateBody?.due).toEqual({
      timestamp: String(Date.parse("2026-12-10T09:00:00+08:00")),
      is_all_day: false,
    });
    expect(taskCreateBody?.members).toEqual([
      { id: "ou_1", type: "user", role: "assignee" },
      { id: "ou_2", type: "user", role: "follower" },
    ]);

    const completed = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_complete_task",
          arguments: { taskGuid: "t1", confirm: true },
        }),
      ),
    ) as { completed?: boolean; completedAt?: string };
    expect(completed.completed).toBe(true);
    expect(completed.completedAt).toBe("2025-10-09T08:53:29.000Z");
    expect(taskPatchBody).toEqual({
      task: { completed_at: expect.any(String) },
      update_fields: ["completed_at"],
    });

    const events = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_events",
          arguments: {
            startTime: "2026-12-05T00:00:00+08:00",
            endTime: "2026-12-06T00:00:00+08:00",
          },
        }),
      ),
    ) as { calendarId?: string; items: Array<{ eventId?: string; location?: string }> };
    expect(events.calendarId).toBe("cal_1");
    expect(events.items[0]?.eventId).toBe("ev_1");
    expect(events.items[0]?.location).toBe("会议室 A");

    const createEventDryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_create_event",
          arguments: {
            summary: "评审",
            startTime: "2026-12-05T10:00:00+08:00",
            endTime: "2026-12-05T11:00:00+08:00",
          },
        }),
      ),
    ) as { dryRun?: boolean };
    expect(createEventDryRun.dryRun).toBe(true);
    expect(eventCreateBody).toBeUndefined();

    const createdEvent = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_create_event",
          arguments: {
            summary: "评审",
            startTime: "2026-12-05T10:00:00+08:00",
            endTime: "2026-12-05T11:00:00+08:00",
            location: "会议室 A",
            attendees: ["ou_2"],
            confirm: true,
          },
        }),
      ),
    ) as { eventId?: string; calendarId?: string; attendeeCount?: number };
    expect(createdEvent.eventId).toBe("ev_new");
    expect(createdEvent.calendarId).toBe("cal_1");
    expect(createdEvent.attendeeCount).toBe(1);
    expect(eventCreateBody?.start_time).toEqual({
      timestamp: String(Date.parse("2026-12-05T10:00:00+08:00") / 1000),
      timezone: "Asia/Shanghai",
    });
    expect(eventCreateBody?.location).toEqual({ name: "会议室 A" });
    expect(attendeeBody).toEqual({
      need_notification: true,
      attendees: [{ type: "user", user_id: "ou_2" }],
    });

    const freebusy = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_freebusy",
          arguments: {
            userId: "ou_2",
            startTime: "2026-12-05T00:00:00+08:00",
            endTime: "2026-12-06T00:00:00+08:00",
          },
        }),
      ),
    ) as { items: Array<{ startTime?: string }> };
    expect(freebusy.items[0]?.startTime).toBe("2026-12-05T02:00:00.000Z");
    expect(freebusyBody).toEqual({
      time_min: "2026-12-04T16:00:00.000Z",
      time_max: "2026-12-05T16:00:00.000Z",
      user_id: "ou_2",
      only_busy: true,
    });

    const selfFreebusy = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_freebusy",
          arguments: {
            startTime: "2026-12-05T00:00:00+08:00",
            endTime: "2026-12-06T00:00:00+08:00",
          },
        }),
      ),
    ) as { items: Array<{ startTime?: string }> };
    expect(selfFreebusy.items[0]?.startTime).toBe("2026-12-05T02:00:00.000Z");
    expect(freebusyBody?.user_id).toBe("ou_self");

    const sheet = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_read_sheet",
          arguments: {
            spreadsheet: "https://example.feishu.cn/sheets/sht1?sheet=s1",
            range: "A1:B2",
          },
        }),
      ),
    ) as { range?: string; values?: unknown[][] };
    expect(sheet.range).toBe("s1!A1:B2");
    expect(sheet.values?.[1]).toEqual(["张三", 95]);

    const writeSheetDryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_write_sheet",
          arguments: {
            spreadsheet: "https://example.feishu.cn/sheets/sht1?sheet=s1",
            range: "A1:B2",
            values: [["姓名", "分数"]],
          },
        }),
      ),
    ) as { dryRun?: boolean };
    expect(writeSheetDryRun.dryRun).toBe(true);
    expect(sheetWriteBody).toBeUndefined();

    const writeSheet = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_write_sheet",
          arguments: {
            spreadsheet: "https://example.feishu.cn/sheets/sht1?sheet=s1",
            range: "A1:B2",
            values: [
              ["姓名", "分数"],
              ["李四", true],
            ],
            confirm: true,
          },
        }),
      ),
    ) as { updatedCells?: number; revision?: number };
    expect(writeSheet.updatedCells).toBe(4);
    expect(writeSheet.revision).toBe(3);
    expect(sheetWriteBody).toEqual({
      valueRange: {
        range: "s1!A1:B2",
        values: [
          ["姓名", "分数"],
          ["李四", "true"],
        ],
      },
    });

    const wiki = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_wiki_search",
          arguments: { query: "规范" },
        }),
      ),
    ) as { items: Array<{ nodeToken?: string; objToken?: string }> };
    expect(wiki.items[0]?.nodeToken).toBe("wik1");
    expect(wiki.items[0]?.objToken).toBe("doc9");
    expect(wikiSearchBody).toEqual({ query: "规范" });

    const appendDryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_append_doc",
          arguments: { document: "doc1", markdown: "追加内容" },
        }),
      ),
    ) as { dryRun?: boolean };
    expect(appendDryRun.dryRun).toBe(true);
    expect(convertBody).toBeUndefined();

    const appended = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_append_doc",
          arguments: { document: "doc1", markdown: "追加内容", confirm: true },
        }),
      ),
    ) as { documentId?: string; insertedBlockIds?: string[]; revisionId?: number };
    expect(appended.documentId).toBe("doc1");
    expect(appended.insertedBlockIds).toEqual(["real1"]);
    expect(appended.revisionId).toBe(7);
    expect(convertBody).toEqual({ content_type: "markdown", content: "追加内容" });
    expect(descendantBody?.children_id).toEqual(["tmp1"]);
    const descendants = descendantBody?.descendants as Array<Record<string, unknown>>;
    expect(descendants[0]?.parent_id).toBeUndefined();

    const createdDoc = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_create_doc",
          arguments: { title: "新文档", markdown: "正文", confirm: true },
        }),
      ),
    ) as {
      document?: { documentId?: string };
      appended?: { documentId?: string; revisionId?: number };
    };
    expect(createdDoc.document?.documentId).toBe("doc_new");
    expect(createdDoc.appended?.revisionId).toBe(8);
    expect(docCreateBody).toEqual({ title: "新文档" });

    const reply = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_reply_message",
          arguments: { messageId: "om_1", text: "收到", confirm: true },
        }),
      ),
    ) as { messageId?: string };
    expect(reply.messageId).toBe("om_reply");
    expect(replyBody?.msg_type).toBe("text");
    expect(JSON.parse(String(replyBody?.content))).toEqual({ text: "收到" });

    const newRecord = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_bitable_create_record",
          arguments: {
            appToken: "app1",
            tableId: "tbl1",
            fields: { 标题: "新记录" },
            confirm: true,
          },
        }),
      ),
    ) as { recordId?: string };
    expect(newRecord.recordId).toBe("rec_new");
    expect(bitableCreateBody).toEqual({ fields: { 标题: "新记录" } });

    const updatedRecord = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_bitable_update_record",
          arguments: {
            appToken: "app1",
            tableId: "tbl1",
            recordId: "rec1",
            fields: { 状态: "已完成" },
            confirm: true,
          },
        }),
      ),
    ) as { recordId?: string; fields?: Record<string, unknown> };
    expect(updatedRecord.recordId).toBe("rec1");
    expect(updatedRecord.fields?.状态).toBe("已完成");
    expect(bitableUpdateBody).toEqual({ fields: { 状态: "已完成" } });

    const drive = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_drive_files",
          arguments: { folderToken: "fld1", orderBy: "EditedTime", direction: "DESC" },
        }),
      ),
    ) as { items: Array<{ token?: string; name?: string; type?: string }> };
    expect(drive.items[0]?.token).toBe("doc1");
    expect(drive.items[0]?.type).toBe("docx");
    expect(driveQuery?.get("folder_token")).toBe("fld1");
    expect(driveQuery?.get("order_by")).toBe("EditedTime");
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

test("P1 write tools are rejected without FEISHU_ENABLE_WRITE", async () => {
  resetCaptures();
  const mock = startMock(routes);
  const server = createServer(new FeishuClient(testConfig(mock.baseUrl)), {
    enableWrite: false,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-p1-gate-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const result = await call(client, {
      name: "feishu_create_task",
      arguments: { summary: "新任务", confirm: true },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("FEISHU_ENABLE_WRITE");
    expect(taskCreateBody).toBeUndefined();

    const sheetResult = await call(client, {
      name: "feishu_write_sheet",
      arguments: {
        spreadsheet: "sht1",
        range: "Sheet1!A1:B2",
        values: [["a"]],
        confirm: true,
      },
    });
    expect(sheetResult.isError).toBe(true);
    expect(textOf(sheetResult)).toContain("FEISHU_ENABLE_WRITE");
    expect(sheetWriteBody).toBeUndefined();
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

function testConfig(baseUrl: string): FeishuClientConfig {
  return {
    baseUrl,
    appId: "cli_test",
    appSecret: "secret",
    userAccessToken: "u-test",
    tokenMode: "auto",
    timeoutMs: 5_000,
    tokenFile: undefined,
    oauthRedirectUri: "http://localhost:3001/callback",
    oauthTokenUrl: `${baseUrl}/open-apis/authen/v2/oauth/token`,
    authUrl: "https://accounts.feishu.cn/open-apis/authen/v1/authorize",
  };
}

function textOf(result: unknown): string {
  const content =
    typeof result === "object" && result !== null && "content" in result
      ? (result as { content?: unknown }).content
      : undefined;
  const block = Array.isArray(content) ? content[0] : undefined;
  if (
    typeof block !== "object" ||
    block === null ||
    !("type" in block) ||
    (block as { type?: unknown }).type !== "text" ||
    typeof (block as { text?: unknown }).text !== "string"
  ) {
    throw new Error("expected text content");
  }
  return (block as { text: string }).text;
}
