import { expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { FeishuClient, type FeishuClientConfig } from "feishu-client";
import { createServer } from "../src/server.ts";
import { call } from "./confirmed.ts";
import { type Route, startMock } from "./mock.ts";

let searchBody: Record<string, unknown> | undefined;
let blockPatchBody: Record<string, unknown> | undefined;
let uploadForm: Record<string, string> | undefined;
let uploadContent = "";
let uploadCalls = 0;

function resetCaptures(): void {
  searchBody = undefined;
  blockPatchBody = undefined;
  uploadForm = undefined;
  uploadContent = "";
  uploadCalls = 0;
}

const longRow = (char: string) => [char.repeat(600)];

const routes = new Map<string, Route>([
  [
    "/open-apis/task/v2/tasks",
    (url) => {
      const page = url.searchParams.get("page_token");
      if (page === "tp2") {
        return Response.json({
          code: 0,
          data: {
            items: [{ guid: "t2", summary: "第二页", completed_at: "0" }],
            has_more: false,
          },
        });
      }
      return Response.json({
        code: 0,
        data: {
          items: [{ guid: "t1", summary: "第一页", completed_at: "0" }],
          has_more: true,
          page_token: "tp2",
        },
      });
    },
  ],
  [
    "/open-apis/sheets/v3/spreadsheets/sht1/sheets/query",
    () =>
      Response.json({
        code: 0,
        data: {
          sheets: [
            {
              sheet_id: "s1",
              title: "数据",
              index: 0,
              hidden: false,
              grid_properties: { row_count: 100, column_count: 5 },
            },
          ],
        },
      }),
  ],
  [
    "/open-apis/sheets/v2/spreadsheets/sht1/values/s1!A1:A3",
    () =>
      Response.json({
        code: 0,
        data: {
          spreadsheetToken: "sht1",
          revision: 2,
          valueRange: {
            range: "s1!A1:A3",
            majorDimension: "ROWS",
            values: [longRow("a"), longRow("b"), longRow("c")],
          },
        },
      }),
  ],
  [
    "/open-apis/suite/docs-api/search/object",
    async (_url, request) => {
      searchBody = (await request.json()) as Record<string, unknown>;
      return Response.json({
        code: 0,
        data: {
          docs_entities: [
            {
              docs_token: "doc1",
              docs_type: "docx",
              title: "周报",
              owner_id: "ou_1",
            },
          ],
          has_more: true,
          total: 10,
        },
      });
    },
  ],
  [
    "/open-apis/docx/v1/documents/doc1/blocks",
    (url) => {
      if (url.searchParams.get("page_token") === "pt2") {
        return Response.json({
          code: 0,
          data: {
            items: [{ block_id: "b3", block_type: 2 }],
            has_more: false,
          },
        });
      }
      return Response.json({
        code: 0,
        data: {
          items: [
            { block_id: "b1", block_type: 2, text: { elements: [] } },
            { block_id: "b2", block_type: 3, heading2: { elements: [] } },
          ],
          has_more: true,
          page_token: "pt2",
        },
      });
    },
  ],
  [
    "/open-apis/docx/v1/documents/doc1/blocks/b1",
    async (_url, request) => {
      blockPatchBody = (await request.json()) as Record<string, unknown>;
      return Response.json({ code: 0, data: { document_revision_id: 9 } });
    },
  ],
  [
    "/open-apis/drive/explorer/v2/root_folder/meta",
    () => Response.json({ code: 0, data: { token: "root1" } }),
  ],
  [
    "/open-apis/drive/v1/files/upload_all",
    async (_url, request) => {
      uploadCalls += 1;
      const form = await request.formData();
      uploadForm = {
        fileName: String(form.get("file_name")),
        parentType: String(form.get("parent_type")),
        parentNode: String(form.get("parent_node")),
        size: String(form.get("size")),
      };
      const file = form.get("file");
      uploadContent = file instanceof File ? await file.text() : "";
      return Response.json({
        code: 0,
        data: {
          file_token: "file_new",
          url: "https://example.feishu.cn/file/file_new",
          version: "1",
        },
      });
    },
  ],
  [
    "/open-apis/drive/v1/files/file1/download",
    () =>
      new Response("hello", {
        headers: { "content-type": "application/octet-stream" },
      }),
  ],
  [
    "/open-apis/drive/v1/files/file2/download",
    () =>
      new Response('{"hello":"world"}', {
        headers: { "content-type": "application/json" },
      }),
  ],
  [
    "/open-apis/drive/v1/files/bad/download",
    () =>
      new Response('{"code":400,"msg":"不是文件"}', {
        headers: { "content-type": "application/json" },
      }),
  ],
]);

test("P2 read tools return metadata, search results, sheet caps, and page tokens", async () => {
  resetCaptures();
  const mock = startMock(routes);
  const server = createServer(new FeishuClient(testConfig(mock.baseUrl)), { enableWrite: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-p2-read-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const sheets = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_sheets",
          arguments: { spreadsheet: "sht1" },
        }),
      ),
    ) as { items: Array<{ sheetId?: string; title?: string; rowCount?: number }> };
    expect(sheets.items[0]?.sheetId).toBe("s1");
    expect(sheets.items[0]?.title).toBe("数据");
    expect(sheets.items[0]?.rowCount).toBe(100);

    const cappedByRows = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_read_sheet",
          arguments: { spreadsheet: "sht1", range: "s1!A1:A3", maxRows: 2 },
        }),
      ),
    ) as { totalRows?: number; returnedRows?: number; truncated?: boolean; values?: unknown[][] };
    expect(cappedByRows.totalRows).toBe(3);
    expect(cappedByRows.returnedRows).toBe(2);
    expect(cappedByRows.truncated).toBe(true);

    const cappedByChars = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_read_sheet",
          arguments: { spreadsheet: "sht1", range: "s1!A1:A3", maxChars: 1000 },
        }),
      ),
    ) as { returnedRows?: number; truncated?: boolean };
    expect(cappedByChars.returnedRows).toBe(1);
    expect(cappedByChars.truncated).toBe(true);

    const docs = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_search_docs",
          arguments: { query: "周报", count: 3, offset: 2 },
        }),
      ),
    ) as { items: Array<{ docsToken?: string; docsType?: string }>; nextOffset?: number };
    expect(docs.items[0]?.docsToken).toBe("doc1");
    expect(docs.items[0]?.docsType).toBe("docx");
    expect(docs.nextOffset).toBe(5);
    expect(searchBody?.search_key).toBe("周报");
    expect(searchBody?.count).toBe(3);
    expect(searchBody?.offset).toBe(2);

    const blocks = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_doc_blocks",
          arguments: { document: "doc1", limit: 2 },
        }),
      ),
    ) as { items: Array<{ block_id?: string }>; nextPageToken?: string; truncated?: boolean };
    expect(blocks.items).toHaveLength(2);
    expect(blocks.items[1]?.block_id).toBe("b2");
    expect(blocks.nextPageToken).toBe("pt2");
    expect(blocks.truncated).toBe(true);

    const nextBlocks = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_doc_blocks",
          arguments: { document: "doc1", limit: 2, pageToken: "pt2" },
        }),
      ),
    ) as { items: Array<{ block_id?: string }>; nextPageToken?: string };
    expect(nextBlocks.items[0]?.block_id).toBe("b3");
    expect(nextBlocks.nextPageToken).toBeUndefined();

    const tasks = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_my_tasks",
          arguments: { limit: 1 },
        }),
      ),
    ) as { items: Array<{ taskGuid?: string }>; nextPageToken?: string };
    expect(tasks.items[0]?.taskGuid).toBe("t1");
    expect(tasks.nextPageToken).toBe("tp2");

    const nextTasks = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_list_my_tasks",
          arguments: { limit: 1, pageToken: "tp2" },
        }),
      ),
    ) as { items: Array<{ taskGuid?: string }>; nextPageToken?: string };
    expect(nextTasks.items[0]?.taskGuid).toBe("t2");
    expect(nextTasks.nextPageToken).toBeUndefined();
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

test("P2 write tools gate, update blocks, and upload/download files", async () => {
  resetCaptures();
  const uploadPath = join(tmpdir(), `feishu-upload-${process.pid}.txt`);
  const oldRoot = process.env.FEISHU_DOWNLOAD_ROOT;
  process.env.FEISHU_DOWNLOAD_ROOT = tmpdir();
  const downloadPath = join(tmpdir(), `feishu-download-${process.pid}.txt`);
  const jsonPath = join(tmpdir(), `feishu-json-${process.pid}.json`);
  const badPath = join(tmpdir(), `feishu-bad-${process.pid}.bin`);
  await Bun.write(uploadPath, "hello");
  await rm(downloadPath, { force: true });
  await rm(jsonPath, { force: true });
  await rm(badPath, { force: true });

  const mock = startMock(routes);
  const server = createServer(new FeishuClient(testConfig(mock.baseUrl)), { enableWrite: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-p2-write-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const patchDryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_update_doc_block",
          arguments: { document: "doc1", blockId: "b1", text: "新内容" },
        }),
      ),
    ) as { dryRun?: boolean };
    expect(patchDryRun.dryRun).toBe(true);
    expect(blockPatchBody).toBeUndefined();

    const patched = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_update_doc_block",
          arguments: { document: "doc1", blockId: "b1", text: "新内容", confirm: true },
        }),
      ),
    ) as { documentId?: string; blockId?: string; revisionId?: number };
    expect(patched.documentId).toBe("doc1");
    expect(patched.blockId).toBe("b1");
    expect(patched.revisionId).toBe(9);
    expect(blockPatchBody).toEqual({
      update_text_elements: { elements: [{ text_run: { content: "新内容" } }] },
    });

    const uploadDryRun = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_upload_drive_file",
          arguments: { filePath: uploadPath },
        }),
      ),
    ) as { dryRun?: boolean };
    expect(uploadDryRun.dryRun).toBe(true);
    expect(uploadCalls).toBe(0);

    const uploaded = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_upload_drive_file",
          arguments: { filePath: uploadPath, confirm: true },
        }),
      ),
    ) as { fileToken?: string; folderToken?: string; size?: number };
    expect(uploaded.fileToken).toBe("file_new");
    expect(uploaded.folderToken).toBe("root1");
    expect(uploaded.size).toBe(5);
    expect(uploadCalls).toBe(1);
    expect(uploadForm?.fileName).toBe(`feishu-upload-${process.pid}.txt`);
    expect(uploadForm?.parentType).toBe("explorer");
    expect(uploadForm?.parentNode).toBe("root1");
    expect(uploadForm?.size).toBe("5");
    expect(uploadContent).toBe("hello");

    for (const name of ["feishu_download_drive_file", "feishu_download_export"]) {
      const args = { fileToken: "file1", outputPath: downloadPath, confirm: false };
      const dry = await client.callTool({ name, arguments: args });
      expect(dry.structuredContent).toMatchObject({
        operationStatus: "preview",
        preview: { overwrite: false },
      });
      expect(await Bun.file(downloadPath).exists()).toBe(false);
      const noPreview = await client.callTool({ name, arguments: { ...args, confirm: true } });
      expect(noPreview.isError).toBe(true);
      expect(await Bun.file(downloadPath).exists()).toBe(false);
    }
    const racePath = `${downloadPath}.race`;
    try {
      const download = () =>
        call(client, {
          name: "feishu_download_drive_file",
          arguments: { fileToken: "file1", outputPath: racePath },
        });
      const attempts = await Promise.all([download(), download()]);
      expect(attempts.filter((a) => a.isError)).toHaveLength(1);
      expect(await Bun.file(racePath).text()).toBe("hello");
      const request = {
        name: "feishu_download_drive_file",
        arguments: { fileToken: "file1", outputPath: racePath, overwrite: true },
      };
      const first = await client.callTool(request);
      await Bun.write(racePath, "other window");
      const changed = await client.callTool({
        ...request,
        arguments: {
          ...request.arguments,
          confirm: true,
          previewId: (first.structuredContent as Record<string, unknown>).previewId,
        },
      });
      expect(changed.isError).toBe(true);
      const oldLimit = process.env.FEISHU_DOWNLOAD_MAX_BYTES;
      try {
        process.env.FEISHU_DOWNLOAD_MAX_BYTES = "3";
        const tooLarge = await call(client, {
          ...request,
          arguments: { ...request.arguments, confirm: true },
        });
        expect(tooLarge.isError).toBe(true);
        expect(textOf(tooLarge)).toContain("限额");
        expect(await Bun.file(racePath).text()).toBe("other window");
      } finally {
        if (oldLimit === undefined) delete process.env.FEISHU_DOWNLOAD_MAX_BYTES;
        else process.env.FEISHU_DOWNLOAD_MAX_BYTES = oldLimit;
      }
    } finally {
      await rm(racePath, { force: true });
    }
    const downloaded = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_download_drive_file",
          arguments: { fileToken: "file1", outputPath: downloadPath },
        }),
      ),
    ) as { bytes?: number; outputPath?: string };
    expect(downloaded.bytes).toBe(5);
    expect(downloaded.outputPath).toBe(downloadPath);
    expect(await Bun.file(downloadPath).text()).toBe("hello");

    const blockedOverwrite = await call(client, {
      name: "feishu_download_drive_file",
      arguments: { fileToken: "file1", outputPath: downloadPath },
    });
    expect(blockedOverwrite.isError).toBe(true);
    expect(textOf(blockedOverwrite)).toContain("已存在");

    const overwritten = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_download_drive_file",
          arguments: {
            fileToken: "file1",
            outputPath: downloadPath,
            overwrite: true,
            confirm: true,
          },
        }),
      ),
    ) as { bytes?: number };
    expect(overwritten.bytes).toBe(5);

    const jsonDownloaded = JSON.parse(
      textOf(
        await call(client, {
          name: "feishu_download_drive_file",
          arguments: { fileToken: "file2", outputPath: jsonPath },
        }),
      ),
    ) as { bytes?: number };
    expect(jsonDownloaded.bytes).toBe(17);
    expect(await Bun.file(jsonPath).text()).toBe('{"hello":"world"}');

    const badDownload = await call(client, {
      name: "feishu_download_drive_file",
      arguments: { fileToken: "bad", outputPath: badPath },
    });
    expect(badDownload.isError).toBe(true);
    expect(textOf(badDownload)).toContain("不是文件");
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
    await rm(uploadPath, { force: true });
    if (oldRoot === undefined) delete process.env.FEISHU_DOWNLOAD_ROOT;
    else process.env.FEISHU_DOWNLOAD_ROOT = oldRoot;
    await rm(downloadPath, { force: true });
    await rm(jsonPath, { force: true });
    await rm(badPath, { force: true });
  }
});

test("P2 write tools are rejected without FEISHU_ENABLE_WRITE", async () => {
  resetCaptures();
  const uploadPath = join(tmpdir(), `feishu-gate-${process.pid}.txt`);
  await Bun.write(uploadPath, "hello");

  const mock = startMock(routes);
  const server = createServer(new FeishuClient(testConfig(mock.baseUrl)), { enableWrite: false });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "feishu-p2-gate-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const blockResult = await call(client, {
      name: "feishu_update_doc_block",
      arguments: { document: "doc1", blockId: "b1", text: "新内容", confirm: true },
    });
    expect(blockResult.isError).toBe(true);
    expect(textOf(blockResult)).toContain("FEISHU_ENABLE_WRITE");
    expect(blockPatchBody).toBeUndefined();

    const uploadResult = await call(client, {
      name: "feishu_upload_drive_file",
      arguments: { filePath: uploadPath, confirm: true },
    });
    expect(uploadResult.isError).toBe(true);
    expect(textOf(uploadResult)).toContain("FEISHU_ENABLE_WRITE");
    expect(uploadCalls).toBe(0);
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
    await rm(uploadPath, { force: true });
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
