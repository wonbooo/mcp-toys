import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { FeishuClient, type FeishuClientConfig } from "feishu-client";
import { createServer } from "../src/server.ts";
import { call } from "./confirmed.ts";
import { type Route, startMock } from "./mock.ts";

let messageCalls = 0;
let capturedMessage: { receive_id?: string; msg_type?: string; content?: string } = {};
let capturedFilter: unknown;
let capturedEmails: string[] | undefined;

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
    () =>
      Response.json({
        code: 0,
        data: { name: "王伟鹏", open_id: "ou_1", email: "w@example.com" },
      }),
  ],
  [
    "/open-apis/contact/v3/users/batch_get_id",
    async (_url, request) => {
      const body = (await request.json()) as { emails?: string[] };
      capturedEmails = body.emails;
      return Response.json({ code: 0, data: { user_list: [{ user_id: "ou_2" }] } });
    },
  ],
  [
    "/open-apis/contact/v3/users/ou_2",
    () =>
      Response.json({
        code: 0,
        data: { user: { open_id: "ou_2", name: "张三", email: "z@example.com" } },
      }),
  ],
  [
    "/open-apis/im/v1/chats",
    () =>
      Response.json({
        code: 0,
        data: {
          items: [{ chat_id: "oc_9", name: "项目群", member_count: 8 }],
          has_more: false,
        },
      }),
  ],
  [
    "/open-apis/im/v1/messages",
    async (url, request) => {
      if (request.method === "GET") {
        expect(url.searchParams.get("container_id")).toBe("oc_9");
        return Response.json({
          code: 0,
          data: {
            items: [
              {
                message_id: "om_9",
                chat_id: "oc_9",
                msg_type: "text",
                create_time: "1760000000000",
                sender: { id: "ou_1", sender_type: "user" },
                body: { content: JSON.stringify({ text: "大家好" }) },
              },
            ],
            has_more: false,
          },
        });
      }

      messageCalls += 1;
      capturedMessage = (await request.json()) as typeof capturedMessage;
      return Response.json({
        code: 0,
        data: { message_id: "om_1", chat_id: "oc_9", create_time: "1760000001000" },
      });
    },
  ],
  [
    "/open-apis/docx/v1/documents/doc1",
    () => Response.json({ code: 0, data: { document: { title: "周报" } } }),
  ],
  [
    "/open-apis/docx/v1/documents/doc1/raw_content",
    () => Response.json({ code: 0, data: { content: "本周完成飞书 MCP 骨架。" } }),
  ],
  [
    "/open-apis/bitable/v1/apps/app1/tables",
    () =>
      Response.json({
        code: 0,
        data: { items: [{ table_id: "tbl1", name: "需求" }], has_more: false },
      }),
  ],
  [
    "/open-apis/bitable/v1/apps/app1/tables/tbl1/records/search",
    async (_url, request) => {
      capturedFilter = ((await request.json()) as { filter?: unknown }).filter;
      return Response.json({
        code: 0,
        data: {
          items: [{ record_id: "rec1", fields: { 标题: "登录", 状态: "进行中" } }],
          has_more: false,
          total: 1,
        },
      });
    },
  ],
]);

test("registers read-only tools and returns normalized data", async () => {
  messageCalls = 0;
  const mock = startMock(routes);
  const config = testConfig(mock.baseUrl);
  const server = createServer(new FeishuClient(config), { enableWrite: false });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-work-mcp-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
      "feishu_append_doc",
      "feishu_batch_create_tasks",
      "feishu_bitable_batch_records",
      "feishu_bitable_create_record",
      "feishu_bitable_list_tables",
      "feishu_bitable_search_records",
      "feishu_bitable_update_record",
      "feishu_cancel_event",
      "feishu_change_task_members",
      "feishu_complete_task",
      "feishu_create_comment",
      "feishu_create_doc",
      "feishu_create_drive_folder",
      "feishu_create_event",
      "feishu_create_subtask",
      "feishu_create_task",
      "feishu_delete_doc_block",
      "feishu_delete_drive_file",
      "feishu_download_drive_file",
      "feishu_download_export",
      "feishu_drive_task_status",
      "feishu_export_document",
      "feishu_export_status",
      "feishu_find_user",
      "feishu_freebusy",
      "feishu_get_approval_definition",
      "feishu_get_approval_instance",
      "feishu_get_drive_event_subscription",
      "feishu_invite_attendees",
      "feishu_list_approval_instances",
      "feishu_list_chats",
      "feishu_list_comments",
      "feishu_list_doc_blocks",
      "feishu_list_drive_files",
      "feishu_list_events",
      "feishu_list_messages",
      "feishu_list_my_tasks",
      "feishu_list_sheets",
      "feishu_move_drive_file",
      "feishu_query_approval_instances",
      "feishu_read_doc",
      "feishu_read_sheet",
      "feishu_reply_comment",
      "feishu_reply_message",
      "feishu_resolve_comment",
      "feishu_search_docs",
      "feishu_send_message",
      "feishu_subscribe_drive_events",
      "feishu_unsubscribe_drive_events",
      "feishu_update_doc_block",
      "feishu_update_event",
      "feishu_update_task",
      "feishu_upload_drive_file",
      "feishu_whoami",
      "feishu_wiki_search",
      "feishu_write_sheet",
    ]);

    const whoami = JSON.parse(
      textOf(await call(client, { name: "feishu_whoami", arguments: {} })),
    ) as { mode: string; user?: { name?: string } };
    expect(whoami.mode).toBe("user");
    expect(whoami.user?.name).toBe("王伟鹏");

    const users = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_find_user",
          arguments: { email: "z@example.com" },
        }),
      ),
    ) as Array<{ name?: string; openId?: string }>;
    expect(capturedEmails).toEqual(["z@example.com"]);
    expect(users[0]?.name).toBe("张三");
    expect(users[0]?.openId).toBe("ou_2");

    const chats = JSON.parse(
      textOf(await call(client, { name: "feishu_list_chats", arguments: {} })),
    ) as { items: Array<{ chatId?: string; name?: string }> };
    expect(chats.items[0]?.name).toBe("项目群");

    const messages = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_messages",
          arguments: { chatId: "oc_9" },
        }),
      ),
    ) as { items: Array<{ text?: string; msgType?: string }> };
    expect(messages.items[0]?.text).toBe("大家好");
    expect(messages.items[0]?.msgType).toBe("text");

    const doc = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_read_doc",
          arguments: { document: "doc1" },
        }),
      ),
    ) as { title?: string; content?: string };
    expect(doc.title).toBe("周报");
    expect(doc.content).toContain("飞书 MCP");

    const tables = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_bitable_list_tables",
          arguments: { appToken: "app1" },
        }),
      ),
    ) as { items: Array<{ tableId?: string; name?: string }> };
    expect(tables.items[0]?.tableId).toBe("tbl1");

    const records = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_bitable_search_records",
          arguments: {
            appToken: "app1",
            tableId: "tbl1",
            filter: {
              conjunction: "and",
              conditions: [{ field_name: "状态", operator: "is", value: ["进行中"] }],
            },
          },
        }),
      ),
    ) as { items: Array<{ recordId?: string; fields?: Record<string, unknown> }> };
    expect(records.items[0]?.recordId).toBe("rec1");
    expect(records.items[0]?.fields?.标题).toBe("登录");
    expect(capturedFilter).toEqual({
      conjunction: "and",
      conditions: [{ field_name: "状态", operator: "is", value: ["进行中"] }],
    });

    const blockedWrite = await call(client, {
      name: "feishu_send_message",
      arguments: { receiveId: "oc_9", receiveIdType: "chat_id", text: "hi", confirm: true },
    });
    expect(blockedWrite.isError).toBe(true);
    expect(textOf(blockedWrite)).toContain("FEISHU_ENABLE_WRITE");
    expect(messageCalls).toBe(0);
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

test("gates writes behind FEISHU_ENABLE_WRITE and confirm", async () => {
  messageCalls = 0;
  capturedMessage = {};
  const mock = startMock(routes);
  const config = testConfig(mock.baseUrl);
  const server = createServer(new FeishuClient(config), { enableWrite: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-write-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const unconfirmed = await client.callTool({
      name: "feishu_send_message",
      arguments: { receiveId: "oc_9", text: "hi", confirm: true },
    });
    expect(unconfirmed.isError).toBe(true);
    const invalidTask = await client.callTool({
      name: "feishu_create_task",
      arguments: { summary: "test", due: "invalid-date" },
    });
    expect(invalidTask.isError).toBe(true);
    const invalidEvent = await client.callTool({
      name: "feishu_create_event",
      arguments: { summary: "test", startTime: 2000, endTime: 1000 },
    });
    expect(invalidEvent.isError).toBe(true);
    const dryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_send_message",
          arguments: { receiveId: "oc_9", receiveIdType: "chat_id", text: "hi" },
        }),
      ),
    ) as { dryRun: boolean; preview: string };
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.preview).toBe("hi");
    expect(messageCalls).toBe(0);

    const sent = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_send_message",
          arguments: { receiveId: "oc_9", receiveIdType: "chat_id", text: "hi", confirm: true },
        }),
      ),
    ) as { messageId?: string };
    expect(sent.messageId).toBe("om_1");
    expect(messageCalls).toBe(1);
    expect(capturedMessage.receive_id).toBe("oc_9");
    expect(capturedMessage.msg_type).toBe("text");
    expect(JSON.parse(capturedMessage.content ?? "{}")).toEqual({ text: "hi" });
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

test("任务改期、成员、批量创建、日程通知与导出使用预览后的请求", async () => {
  const calls: Array<{ method: string; url: string; body: unknown }> = [];
  const task = "/open-apis/task/v2/tasks",
    event = "/open-apis/calendar/v4/calendars/c/events/e",
    drive = "/open-apis/drive/v1/export_tasks";
  const map = new Map(routes);
  const ok = (data: unknown) => Response.json({ code: 0, data });
  map.set("/open-apis/bitable/v1/apps/a/tables/b/records/record", () =>
    ok({ record: { record_id: "record", fields: {} } }),
  );
  let count = 0;
  for (const path of [
    task,
    `${task}/t`,
    `${task}/t/add_members`,
    `${task}/t/subtasks`,
    event,
    `${event}/attendees`,
    drive,
    `${drive}/ticket`,
    "/open-apis/bitable/v1/apps/a/tables/b/records/batch_update",
    "/open-apis/drive/v1/files/task_check",
  ]) {
    map.set(path, async (url, req) => {
      if (req.method === "GET") {
        if (path === `${drive}/ticket`) return ok({ result: { file_token: "export1" } });
        if (path.endsWith("task_check")) return ok({ status: 2 });
        return ok({ id: "t", summary: "修改前" });
      }
      calls.push({
        method: req.method,
        url: url.toString(),
        body: await req.json().catch(() => null),
      });
      if (path === task && ++count === 2) return Response.json({ code: 123, msg: "无法创建" });
      if (path === drive) return ok({ ticket: "ticket" });
      return ok({ task: { guid: "t", summary: "修改后" } });
    });
  }
  const mock = startMock(map);
  const server = createServer(new FeishuClient(testConfig(mock.baseUrl)), { enableWrite: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-flows", version: "1" });
  const execute = async (name: string, args: Record<string, unknown>) => {
    const reply = await call(client, {
      name: `feishu_${name}`,
      arguments: { ...args, confirm: true },
    });
    expect(reply.isError, textOf(reply)).not.toBe(true);
    return reply.structuredContent as Record<string, unknown>;
  };
  try {
    await Promise.all([server.connect(b), client.connect(a)]);
    await execute("update_task", {
      taskGuid: "t",
      summary: "修改后",
      due: "2026-12-25T12:00:00+08:00",
    });
    expect(calls[0]).toMatchObject({
      method: "PATCH",
      body: { update_fields: ["summary", "due"] },
    });
    await execute("change_task_members", {
      taskGuid: "t",
      action: "add",
      openIds: ["ou_a", "ou_a"],
    });
    expect(calls.at(-1)?.body).toEqual({
      members: [{ type: "user", id: "ou_a", role: "assignee" }],
    });
    await execute("create_subtask", { parentGuid: "t", summary: "子任务" });
    const batch = await execute("batch_create_tasks", {
      tasks: [{ summary: "A" }, { summary: "B" }, { summary: "C" }],
    });
    expect(batch).toMatchObject({
      operationStatus: "partial",
      verifyIndex: 1,
      remaining: [{ summary: "C" }],
    });
    expect(count).toBe(2);
    const base = { calendarId: "c", eventId: "e", notify: false };
    await execute("update_event", { ...base, startTime: 1800000000, endTime: 1800003600 });
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { need_notification: false } });
    await execute("invite_attendees", { ...base, openIds: ["ou_a"] });
    expect(calls.at(-1)?.body).toMatchObject({ attendees: [{ type: "user", user_id: "ou_a" }] });
    await execute("cancel_event", base);
    expect(calls.at(-1)?.method).toBe("DELETE");
    expect(calls.at(-1)?.url).toContain("need_notification=false");
    await execute("bitable_batch_records", {
      appToken: "a",
      tableId: "b",
      action: "update",
      records: [{ recordId: "record", fields: { title: "1" } }],
    });
    expect(calls.at(-1)?.body).toMatchObject({
      records: [{ record_id: "record", fields: { title: "1" } }],
    });
    const result = await execute("export_document", {
      token: "doc",
      type: "docx",
      extension: "pdf",
    });
    expect(result).toMatchObject({ ticket: "ticket", operationStatus: "pending" });
    const lookup = await client.callTool({
      name: "feishu_export_status",
      arguments: { token: "doc", ticket: result.ticket },
    });
    expect(lookup.structuredContent).toMatchObject({ result: { file_token: "export1" } });
    const asyncTask = await client.callTool({
      name: "feishu_drive_task_status",
      arguments: { taskId: "id" },
    });
    expect(asyncTask.structuredContent).toMatchObject({ status: 2, taskId: "id" });
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});
