import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { FeishuClient, type FeishuClientConfig } from "feishu-client";
import { createServer } from "../src/server.ts";
import { call } from "./confirmed.ts";
import { type Route, startMock } from "./mock.ts";

let createFolderBody: Record<string, unknown> | undefined;
let moveBody: Record<string, unknown> | undefined;
let deleteFileType: string | null = null;
let eventQuery: Record<string, string | null> | undefined;
let docRevision = 11;
let deleteBlockBody: Record<string, unknown> | undefined;
let commentCreateBody: Record<string, unknown> | undefined;
let commentCreateFileType: string | null = null;
let commentReplyBody: Record<string, unknown> | undefined;
let commentPatchBody: Record<string, unknown> | undefined;
let commentListQuery: Record<string, string | null> | undefined;
let approvalQueryBody: Record<string, unknown> | undefined;
let approvalListQuery: Record<string, string | null> | undefined;

function resetCaptures(): void {
  createFolderBody = undefined;
  moveBody = undefined;
  deleteFileType = null;
  eventQuery = undefined;
  deleteBlockBody = undefined;
  commentCreateBody = undefined;
  commentCreateFileType = null;
  commentReplyBody = undefined;
  commentPatchBody = undefined;
  commentListQuery = undefined;
  approvalQueryBody = undefined;
  approvalListQuery = undefined;
}

function queryOf(url: URL): Record<string, string | null> {
  return {
    file_type: url.searchParams.get("file_type"),
    event_type: url.searchParams.get("event_type"),
    type: url.searchParams.get("type"),
    approval_code: url.searchParams.get("approval_code"),
    start_time: url.searchParams.get("start_time"),
    end_time: url.searchParams.get("end_time"),
  };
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
    "/open-apis/drive/v1/files/create_folder",
    async (_url, request) => {
      createFolderBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: { token: "fld_new", url: "https://example.feishu.cn/drive/folder/fld_new" },
      });
    },
  ],
  [
    "/open-apis/drive/v1/files/file1/move",
    async (_url, request) => {
      moveBody = (await request.json()) as Record<string, unknown>;
      return Response.json({ code: 0, data: { task_id: "task_move" } });
    },
  ],
  [
    "/open-apis/drive/v1/files/file1",
    (url, request) => {
      if (request.method !== "DELETE") {
        return Response.json({ code: 404, msg: "not a delete" }, { status: 404 });
      }
      deleteFileType = url.searchParams.get("type");
      return Response.json({ code: 0, data: { task_id: "task_delete" } });
    },
  ],
  [
    "/open-apis/drive/v1/files/file1/subscribe",
    (url) => {
      eventQuery = queryOf(url);
      return Response.json({ code: 0, data: {} });
    },
  ],
  [
    "/open-apis/drive/v1/files/file1/get_subscribe",
    (url) => {
      eventQuery = queryOf(url);
      return Response.json({ code: 0, data: { is_subscribe: true } });
    },
  ],
  [
    "/open-apis/drive/v1/files/file1/delete_subscribe",
    (url) => {
      eventQuery = queryOf(url);
      return Response.json({ code: 0, data: {} });
    },
  ],
  [
    "/open-apis/docx/v1/documents/doc1",
    () => Response.json({ code: 0, data: { document: { revision_id: docRevision } } }),
  ],
  [
    "/open-apis/docx/v1/documents/doc1/blocks",
    () =>
      Response.json({
        code: 0,
        data: {
          items: [
            { block_id: "doc1", block_type: 1, children: ["b1", "b2"] },
            { block_id: "b1", block_type: 2, children: ["c1"] },
            { block_id: "b2", block_type: 2, children: [] },
            { block_id: "c1", block_type: 2, children: [] },
          ],
          has_more: false,
        },
      }),
  ],
  [
    "/open-apis/docx/v1/documents/doc1/blocks/b1/children/batch_delete",
    async (_url, request) => {
      expect(_url.searchParams.get("document_revision_id")).toBe("11");
      expect(_url.searchParams.get("client_token")).toBeTruthy();
      deleteBlockBody = (await request.json()) as Record<string, unknown>;
      return Response.json({ code: 0, data: { document_revision_id: 12 } });
    },
  ],
  [
    "/open-apis/drive/v1/files/doc1/comments",
    async (url, request) => {
      if (request.method === "POST") {
        commentCreateFileType = url.searchParams.get("file_type");
        commentCreateBody = (await request.json()) as Record<string, unknown>;
        return Response.json({
          code: 0,
          data: {
            comment_id: "cm_new",
            user_id: "ou_1",
            is_whole: true,
            is_solved: false,
            reply_list: {
              replies: [
                {
                  reply_id: "r_new",
                  content: { elements: [{ type: "text_run", text_run: { text: "新评论" } }] },
                },
              ],
            },
          },
        });
      }
      commentListQuery = queryOf(url);
      return Response.json({
        code: 0,
        data: {
          items: [
            {
              comment_id: "cm1",
              user_id: "ou_1",
              create_time: 1760000000000,
              is_solved: false,
              is_whole: true,
              quote: "第一段",
              reply_list: {
                replies: [
                  {
                    reply_id: "r1",
                    user_id: "ou_2",
                    create_time: 1760000001000,
                    content: {
                      elements: [{ type: "text_run", text_run: { text: "请补充数据" } }],
                    },
                  },
                ],
              },
            },
          ],
          has_more: false,
        },
      });
    },
  ],
  [
    "/open-apis/drive/v1/files/doc1/comments/cm1/replies",
    async (url, request) => {
      commentCreateFileType = url.searchParams.get("file_type");
      commentReplyBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          reply_id: "r2",
          user_id: "ou_1",
          content: { elements: [{ type: "text_run", text_run: { text: "已更新" } }] },
        },
      });
    },
  ],
  [
    "/open-apis/drive/v1/files/doc1/comments/cm1",
    async (_url, request) => {
      commentPatchBody = (await request.json()) as Record<string, unknown>;
      return Response.json({ code: 0, data: { data: "ok" } });
    },
  ],
  [
    "/open-apis/approval/v4/approvals/AC1",
    () =>
      Response.json({
        code: 0,
        data: {
          approval_name: "采购申请",
          status: "ACTIVE",
          form: '{"widgets":[]}',
          node_list: [{ name: "审批节点", node_id: "node1", node_type: "OR" }],
          viewers: [{ type: "TENANT" }],
          approval_admin_ids: ["ou_admin"],
        },
      }),
  ],
  [
    "/open-apis/approval/v4/instances",
    (url) => {
      approvalListQuery = queryOf(url);
      return Response.json({
        code: 0,
        data: {
          instance_code_list: ["INS1", "INS2"],
          page_token: "",
          has_more: false,
        },
      });
    },
  ],
  [
    "/open-apis/approval/v4/instances/INS1",
    () =>
      Response.json({
        code: 0,
        data: {
          approval_name: "采购申请",
          definition_code: "AC1",
          instance_code: "INS1",
          user_id: "ou_1",
          serial_number: "202612040001",
          status: "APPROVED",
          start_time: "1764800000000",
          end_time: "1764803600000",
          form: '{"amount":100}',
          task_list: [{ id: "t1", user_id: "ou_2", status: "APPROVED" }],
          comment_list: [{ id: "c1", user_id: "ou_2", comment: "同意" }],
          timeline: [{ type: "PASS", create_time: "1764803000000" }],
        },
      }),
  ],
  [
    "/open-apis/approval/v4/instances/query",
    async (_url, request) => {
      approvalQueryBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          count: 1,
          instance_list: [
            {
              approval: { code: "AC1", name: "采购申请" },
              instance: {
                code: "INS1",
                user_id: "ou_1",
                status: "approved",
                title: "采购 100 元",
                serial_id: "202612040001",
                start_time: "1764800000000",
                end_time: "1764803600000",
                link: {
                  pc_link: "https://example.feishu.cn/approval/INS1",
                  mobile_link: "https://example.feishu.cn/m/INS1",
                },
              },
            },
          ],
          has_more: false,
        },
      });
    },
  ],
]);

test("P3 read tools return comments, block deletion targets, and approvals", async () => {
  resetCaptures();
  const mock = startMock(routes);
  const server = createServer(new FeishuClient(testConfig(mock.baseUrl)), { enableWrite: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-p3-read-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const comments = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_comments",
          arguments: { fileToken: "doc1", fileType: "docx", isSolved: false, limit: 10 },
        }),
      ),
    ) as {
      items: Array<{
        commentId?: string;
        isSolved?: boolean;
        isWhole?: boolean;
        quote?: string;
        replies?: Array<{ replyId?: string; elements?: Array<{ text?: string }> }>;
      }>;
    };
    expect(comments.items[0]?.commentId).toBe("cm1");
    expect(comments.items[0]?.isSolved).toBe(false);
    expect(comments.items[0]?.isWhole).toBe(true);
    expect(comments.items[0]?.quote).toBe("第一段");
    expect(comments.items[0]?.replies?.[0]?.replyId).toBe("r1");
    expect(comments.items[0]?.replies?.[0]?.elements?.[0]?.text).toBe("请补充数据");
    expect(commentListQuery?.file_type).toBe("docx");

    const definition = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_get_approval_definition",
          arguments: { approvalCode: "AC1" },
        }),
      ),
    ) as {
      approvalCode?: string;
      name?: string;
      status?: string;
      nodeList?: Array<{ node_id?: string }>;
      adminIds?: string[];
    };
    expect(definition.approvalCode).toBe("AC1");
    expect(definition.name).toBe("采购申请");
    expect(definition.status).toBe("ACTIVE");
    expect(definition.nodeList?.[0]?.node_id).toBe("node1");
    expect(definition.adminIds).toEqual(["ou_admin"]);

    const isoStart = "2026-12-01T00:00:00+08:00";
    const isoEnd = "2026-12-02T00:00:00+08:00";
    const list = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_approval_instances",
          arguments: { approvalCode: "AC1", startTime: isoStart, endTime: isoEnd },
        }),
      ),
    ) as { instanceCodes?: string[]; truncated?: boolean };
    expect(list.instanceCodes).toEqual(["INS1", "INS2"]);
    expect(list.truncated).toBe(false);
    expect(approvalListQuery?.approval_code).toBe("AC1");
    expect(approvalListQuery?.start_time).toBe(String(Date.parse(isoStart)));
    expect(approvalListQuery?.end_time).toBe(String(Date.parse(isoEnd)));

    const detail = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_get_approval_instance",
          arguments: { instanceId: "INS1" },
        }),
      ),
    ) as {
      instanceCode?: string;
      approvalCode?: string;
      approvalName?: string;
      status?: string;
      tasks?: unknown[];
      comments?: unknown[];
      timeline?: unknown[];
    };
    expect(detail.instanceCode).toBe("INS1");
    expect(detail.approvalCode).toBe("AC1");
    expect(detail.approvalName).toBe("采购申请");
    expect(detail.status).toBe("APPROVED");
    expect(detail.tasks).toHaveLength(1);
    expect(detail.comments).toHaveLength(1);
    expect(detail.timeline).toHaveLength(1);

    const queried = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_query_approval_instances",
          arguments: {
            userId: "ou_1",
            approvalCode: "AC1",
            instanceStatus: "APPROVED",
            startTimeFrom: isoStart,
            startTimeTo: isoEnd,
          },
        }),
      ),
    ) as {
      count?: number;
      items: Array<{
        instanceCode?: string;
        approvalName?: string;
        status?: string;
        title?: string;
        link?: { pc?: string };
      }>;
    };
    expect(queried.count).toBe(1);
    expect(queried.items[0]?.instanceCode).toBe("INS1");
    expect(queried.items[0]?.approvalName).toBe("采购申请");
    expect(queried.items[0]?.status).toBe("approved");
    expect(queried.items[0]?.title).toBe("采购 100 元");
    expect(queried.items[0]?.link?.pc).toBe("https://example.feishu.cn/approval/INS1");
    expect(approvalQueryBody?.user_id).toBe("ou_1");
    expect(approvalQueryBody?.approval_code).toBe("AC1");
    expect(approvalQueryBody?.instance_status).toBe("APPROVED");
    expect(approvalQueryBody?.instance_start_time_from).toBe(String(Date.parse(isoStart)));
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

test("P3 write tools gate, delete blocks, and manage comments and drive", async () => {
  resetCaptures();
  const mock = startMock(routes);
  const server = createServer(new FeishuClient(testConfig(mock.baseUrl)), { enableWrite: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-p3-write-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const req = { name: "feishu_delete_doc_block", arguments: { document: "doc1", blockId: "c1" } };
    const plan = await client.callTool(req);
    expect(plan.isError).not.toBe(true);
    docRevision = 12;
    try {
      const changed = await client.callTool({
        ...req,
        arguments: {
          ...req.arguments,
          confirm: true,
          previewId: (plan.structuredContent as { previewId: string }).previewId,
        },
      });
      expect(changed.isError).toBe(true);
      expect(deleteBlockBody).toBeUndefined();
    } finally {
      docRevision = 11;
    }
    const folderDryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_create_drive_folder",
          arguments: { name: "周报归档" },
        }),
      ),
    ) as { dryRun?: boolean };
    expect(folderDryRun.dryRun).toBe(true);
    expect(createFolderBody).toBeUndefined();

    const folder = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_create_drive_folder",
          arguments: { name: "周报归档", folderToken: "fld_parent", confirm: true },
        }),
      ),
    ) as { folderToken?: string; url?: string };
    expect(folder.folderToken).toBe("fld_new");
    expect(folder.url).toBe("https://example.feishu.cn/drive/folder/fld_new");
    expect(createFolderBody).toEqual({ name: "周报归档", folder_token: "fld_parent" });

    const moved = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_move_drive_file",
          arguments: {
            fileToken: "file1",
            type: "file",
            folderToken: "fld_new",
            confirm: true,
          },
        }),
      ),
    ) as { fileToken?: string; taskId?: string };
    expect(moved.taskId).toBe("task_move");
    expect(moveBody).toEqual({ type: "file", folder_token: "fld_new" });

    const deleted = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_delete_drive_file",
          arguments: { fileToken: "file1", type: "file", confirm: true },
        }),
      ),
    ) as { taskId?: string };
    expect(deleted.taskId).toBe("task_delete");
    expect(deleteFileType).toBe("file");

    const subscribed = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_subscribe_drive_events",
          arguments: { fileToken: "file1", fileType: "docx", confirm: true },
        }),
      ),
    ) as { subscribed?: boolean };
    expect(subscribed.subscribed).toBe(true);
    expect(eventQuery?.file_type).toBe("docx");
    expect(eventQuery?.event_type).toBeNull();

    const subscription = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_get_drive_event_subscription",
          arguments: { fileToken: "file1", fileType: "docx" },
        }),
      ),
    ) as { subscribed?: boolean };
    expect(subscription.subscribed).toBe(true);

    const unsubscribed = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_unsubscribe_drive_events",
          arguments: { fileToken: "file1", fileType: "docx", confirm: true },
        }),
      ),
    ) as { subscribed?: boolean };
    expect(unsubscribed.subscribed).toBe(false);

    const blockDryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_delete_doc_block",
          arguments: { document: "doc1", blockId: "c1" },
        }),
      ),
    ) as { dryRun?: boolean };
    expect(blockDryRun.dryRun).toBe(true);
    expect(deleteBlockBody).toBeUndefined();

    const block = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_delete_doc_block",
          arguments: { document: "doc1", blockId: "c1", confirm: true },
        }),
      ),
    ) as {
      documentId?: string;
      blockId?: string;
      parentBlockId?: string;
      index?: number;
      revisionId?: number;
    };
    expect(block.documentId).toBe("doc1");
    expect(block.blockId).toBe("c1");
    expect(block.parentBlockId).toBe("b1");
    expect(block.index).toBe(0);
    expect(block.revisionId).toBe(12);
    expect(deleteBlockBody).toEqual({ start_index: 0, end_index: 1 });

    const created = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_create_comment",
          arguments: { fileToken: "doc1", fileType: "docx", text: "整体没问题", confirm: true },
        }),
      ),
    ) as { commentId?: string; comment?: { isWhole?: boolean } };
    expect(created.commentId).toBe("cm_new");
    expect(created.comment?.isWhole).toBe(true);
    expect(commentCreateFileType).toBe("docx");
    expect(commentCreateBody).toEqual({
      reply_list: {
        replies: [
          {
            content: {
              elements: [{ type: "text_run", text_run: { text: "整体没问题" } }],
            },
          },
        ],
      },
    });

    const replied = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_reply_comment",
          arguments: {
            fileToken: "doc1",
            fileType: "docx",
            commentId: "cm1",
            text: "已更新",
            confirm: true,
          },
        }),
      ),
    ) as { replyId?: string; elements?: Array<{ text?: string }> };
    expect(replied.replyId).toBe("r2");
    expect(replied.elements?.[0]?.text).toBe("已更新");
    expect(commentReplyBody).toEqual({
      content: { elements: [{ type: "text_run", text_run: { text: "已更新" } }] },
    });

    const resolved = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_resolve_comment",
          arguments: { fileToken: "doc1", fileType: "docx", commentId: "cm1", confirm: true },
        }),
      ),
    ) as { commentId?: string; isSolved?: boolean };
    expect(resolved.commentId).toBe("cm1");
    expect(resolved.isSolved).toBe(true);
    expect(commentPatchBody).toEqual({ is_solved: true });

    const folderEvent = await call(client, {
      name: "feishu_subscribe_drive_events",
      arguments: {
        fileToken: "file1",
        fileType: "folder",
        eventType: "file.created_in_folder_v1",
        confirm: false,
      },
    });
    expect(JSON.parse(textOf(folderEvent)).dryRun).toBe(true);
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

test("P3 write tools are rejected without FEISHU_ENABLE_WRITE", async () => {
  resetCaptures();
  const mock = startMock(routes);
  const server = createServer(new FeishuClient(testConfig(mock.baseUrl)), { enableWrite: false });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-p3-gate-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    for (const [name, args] of [
      ["feishu_delete_drive_file", { fileToken: "file1", type: "file", confirm: true }],
      ["feishu_create_comment", { fileToken: "doc1", fileType: "docx", text: "hi", confirm: true }],
      ["feishu_delete_doc_block", { document: "doc1", blockId: "c1", confirm: true }],
    ] as const) {
      const result = await call(client, { name, arguments: args });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("FEISHU_ENABLE_WRITE");
    }
    expect(deleteFileType).toBeNull();
    expect(deleteBlockBody).toBeUndefined();
    expect(commentCreateBody).toBeUndefined();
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
