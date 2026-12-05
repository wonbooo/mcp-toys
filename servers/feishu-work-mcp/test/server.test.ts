import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { FeishuClient, type FeishuClientConfig } from "feishu-client";
import { createServer } from "../src/server.ts";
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
      "feishu_bitable_create_record",
      "feishu_bitable_list_tables",
      "feishu_bitable_search_records",
      "feishu_bitable_update_record",
      "feishu_complete_task",
      "feishu_create_comment",
      "feishu_create_doc",
      "feishu_create_drive_folder",
      "feishu_create_event",
      "feishu_create_task",
      "feishu_delete_doc_block",
      "feishu_delete_drive_file",
      "feishu_download_drive_file",
      "feishu_find_user",
      "feishu_freebusy",
      "feishu_get_approval_definition",
      "feishu_get_approval_instance",
      "feishu_get_drive_event_subscription",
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
      "feishu_upload_drive_file",
      "feishu_whoami",
      "feishu_wiki_search",
      "feishu_write_sheet",
    ]);

    const whoami = JSON.parse(
      textOf(await client.callTool({ name: "feishu_whoami", arguments: {} })),
    ) as { mode: string; user?: { name?: string } };
    expect(whoami.mode).toBe("user");
    expect(whoami.user?.name).toBe("王伟鹏");

    const users = JSON.parse(
      textOf(
        await client.callTool({
          name: "feishu_find_user",
          arguments: { email: "z@example.com" },
        }),
      ),
    ) as Array<{ name?: string; openId?: string }>;
    expect(capturedEmails).toEqual(["z@example.com"]);
    expect(users[0]?.name).toBe("张三");
    expect(users[0]?.openId).toBe("ou_2");

    const chats = JSON.parse(
      textOf(await client.callTool({ name: "feishu_list_chats", arguments: {} })),
    ) as { items: Array<{ chatId?: string; name?: string }> };
    expect(chats.items[0]?.name).toBe("项目群");

    const messages = JSON.parse(
      textOf(
        await client.callTool({
          name: "feishu_list_messages",
          arguments: { chatId: "oc_9" },
        }),
      ),
    ) as { items: Array<{ text?: string; msgType?: string }> };
    expect(messages.items[0]?.text).toBe("大家好");
    expect(messages.items[0]?.msgType).toBe("text");

    const doc = JSON.parse(
      textOf(
        await client.callTool({
          name: "feishu_read_doc",
          arguments: { document: "doc1" },
        }),
      ),
    ) as { title?: string; content?: string };
    expect(doc.title).toBe("周报");
    expect(doc.content).toContain("飞书 MCP");

    const tables = JSON.parse(
      textOf(
        await client.callTool({
          name: "feishu_bitable_list_tables",
          arguments: { appToken: "app1" },
        }),
      ),
    ) as { items: Array<{ tableId?: string; name?: string }> };
    expect(tables.items[0]?.tableId).toBe("tbl1");

    const records = JSON.parse(
      textOf(
        await client.callTool({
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

    const blockedWrite = await client.callTool({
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

    const dryRun = JSON.parse(
      textOf(
        await client.callTool({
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
        await client.callTool({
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
