import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { isRecord, ZentaoClient } from "zentao-client";
import { ZentaoDomain } from "../src/client/domain.ts";
import type { ZentaoConfig } from "../src/config.ts";
import { createServer } from "../src/server.ts";
import { type Route, startMock } from "./mock.ts";

let writeCalls = 0;

const routes = new Map<string, Route>([
  [
    "/executions",
    () =>
      Response.json({
        status: "success",
        executions: [{ id: "1", name: "一期", status: "doing", project: "7", projectName: "项目" }],
        pager: { recTotal: 1, recPerPage: 1000, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/executions/1/tasks",
    () =>
      Response.json({
        status: "success",
        tasks: [
          {
            id: "5",
            name: "修复登录",
            status: "doing",
            pri: "1",
            assignedTo: "me",
            execution: "1",
            project: "7",
            product: "10",
            deadline: "2026-12-10",
            openedBy: "me",
            lastEditedDate: "2026-12-01 10:00:00",
          },
          { id: "6", name: "已关闭任务", status: "closed", assignedTo: "me" },
        ],
        pager: { recTotal: 2, recPerPage: 1000, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/products",
    () =>
      Response.json({
        status: "success",
        products: [{ id: "10", name: "主产品", status: "normal" }],
        pager: { recTotal: 1, recPerPage: 1000, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/products/10/bugs",
    () =>
      Response.json({
        status: "success",
        bugs: [
          {
            id: "9",
            title: "登录报错",
            status: "active",
            severity: "3",
            pri: "1",
            assignedTo: "me",
            openedBy: "me",
            product: "10",
            project: "7",
            execution: "1",
            module: "1",
          },
          {
            id: "10",
            title: "别人的 Bug",
            status: "active",
            pri: "2",
            assignedTo: "other",
            openedBy: "other",
          },
          {
            id: "11",
            title: "已关闭 Bug",
            status: "closed",
            pri: "1",
            assignedTo: "me",
            openedBy: "me",
          },
        ],
        pager: { recTotal: 3, recPerPage: 1000, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/tasks/5",
    () =>
      Response.json({
        status: "success",
        task: {
          id: "5",
          name: "修复登录",
          status: "doing",
          assignedTo: "me",
          desc: "复现步骤：打开登录页",
        },
        actions: [{ actor: "me", action: "opened", date: "2026-11-01 10:00:00", comment: "创建" }],
      }),
  ],
  [
    "/bugs/9",
    () =>
      Response.json({
        status: "success",
        bug: {
          id: "9",
          title: "登录报错",
          status: "active",
          assignedTo: "me",
          steps: "1. 打开页面\n2. 点击登录",
        },
        actions: [{ actor: "me", action: "opened", date: "2026-11-01 10:00:00", comment: "创建" }],
      }),
  ],
  [
    "/bugs",
    () => {
      writeCalls += 1;
      return Response.json({ status: "success", id: "99" });
    },
  ],
]);

test("registers read-only tools and returns normalized data", async () => {
  const mock = startMock(routes);
  const config: ZentaoConfig = {
    baseUrl: mock.baseUrl,
    token: "tkn",
    account: "me",
    webUrl: "https://zentao.example",
    timeoutMs: 5_000,
    concurrency: 2,
    enableWrite: false,
  };
  const domain = new ZentaoDomain(new ZentaoClient(config));
  const server = createServer(domain, { enableWrite: false });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "zentao-v2-mcp-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
      "zentao_activate_bug",
      "zentao_activate_task",
      "zentao_api_read",
      "zentao_api_write",
      "zentao_assign_bug",
      "zentao_assign_task",
      "zentao_close_bug",
      "zentao_close_task",
      "zentao_create_bug",
      "zentao_create_task",
      "zentao_finish_task",
      "zentao_get_bug",
      "zentao_get_task",
      "zentao_list_endpoints",
      "zentao_list_executions",
      "zentao_list_my_bugs",
      "zentao_list_my_tasks",
      "zentao_list_products",
      "zentao_list_projects",
      "zentao_resolve_bug",
      "zentao_start_task",
      "zentao_update_bug",
      "zentao_update_progress",
      "zentao_update_task",
      "zentao_whoami",
      "zentao_work_overview",
    ]);

    const whoami = JSON.parse(
      textOf(await client.callTool({ name: "zentao_whoami", arguments: {} })),
    ) as { account: string | null; authenticated: boolean };
    expect(whoami.account).toBe("me");
    expect(whoami.authenticated).toBe(true);

    const products = JSON.parse(
      textOf(await client.callTool({ name: "zentao_list_products", arguments: { limit: 5 } })),
    ) as { items: Array<{ name?: string }>; total?: number };
    expect(products.total).toBe(1);
    expect(products.items[0]?.name).toBe("主产品");

    const tasks = JSON.parse(
      textOf(await client.callTool({ name: "zentao_list_my_tasks", arguments: {} })),
    ) as { total: number; items: Array<{ title?: string; url?: string }> };
    expect(tasks.total).toBe(1);
    expect(tasks.items[0]?.title).toBe("修复登录");
    expect(tasks.items[0]?.url).toBe("https://zentao.example/task-view-5.html");

    const bugs = JSON.parse(
      textOf(await client.callTool({ name: "zentao_list_my_bugs", arguments: {} })),
    ) as { total: number; items: Array<{ title?: string; url?: string }> };
    expect(bugs.total).toBe(1);
    expect(bugs.items[0]?.title).toBe("登录报错");
    expect(bugs.items[0]?.url).toBe("https://zentao.example/bug-view-9.html");

    const task = JSON.parse(
      textOf(await client.callTool({ name: "zentao_get_task", arguments: { id: 5 } })),
    ) as { desc?: string; recentActions: unknown[] };
    expect(task.desc).toContain("复现步骤");
    expect(task.recentActions).toHaveLength(1);

    const bug = JSON.parse(
      textOf(await client.callTool({ name: "zentao_get_bug", arguments: { id: 9 } })),
    ) as { steps?: string; recentActions: unknown[] };
    expect(bug.steps).toContain("打开页面");
    expect(bug.recentActions).toHaveLength(1);

    const endpointList = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_endpoints",
          arguments: { keyword: "bugs", limit: 100 },
        }),
      ),
    ) as {
      total: number;
      tags: string[];
      items: Array<{ id: string; method: string; path: string }>;
    };
    expect(endpointList.items.some((endpoint) => endpoint.id === "bugs.create")).toBe(true);
    expect(endpointList.items.some((endpoint) => endpoint.id === "bugs.resolve")).toBe(true);
    expect(endpointList.tags).toContain("Bug");

    const endpointSchema = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_endpoints",
          arguments: { keyword: "bugs.create", includeSchema: true },
        }),
      ),
    ) as { items: Array<{ bodyFields: Array<{ name: string }> }> };
    expect(endpointSchema.items[0]?.bodyFields.some((field) => field.name === "title")).toBe(true);

    const readResult = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_api_read",
          arguments: { endpoint: "products.list", query: { browseType: "all" } },
        }),
      ),
    ) as { data: { products?: unknown[] } };
    expect(readResult.data.products).toHaveLength(1);

    const allProducts = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_api_read",
          arguments: { endpoint: "products.list", allPages: true },
        }),
      ),
    ) as { items: unknown[]; total: number };
    expect(allProducts.total).toBe(1);
    expect(allProducts.items).toHaveLength(1);

    const wrongRead = await client.callTool({
      name: "zentao_api_read",
      arguments: { endpoint: "bugs.create" },
    });
    expect(wrongRead.isError).toBe(true);

    const blockedWrite = await client.callTool({
      name: "zentao_api_write",
      arguments: { endpoint: "bugs.create", body: { title: "x" }, confirm: true },
    });
    expect(blockedWrite.isError).toBe(true);
    expect(textOf(blockedWrite)).toContain("ZENTAO_ENABLE_WRITE");
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

test("gates writes behind ZENTAO_ENABLE_WRITE and confirm", async () => {
  writeCalls = 0;
  const mock = startMock(routes);
  const config: ZentaoConfig = {
    baseUrl: mock.baseUrl,
    token: "tkn",
    account: "me",
    webUrl: "https://zentao.example",
    timeoutMs: 5_000,
    concurrency: 2,
    enableWrite: true,
  };
  const domain = new ZentaoDomain(new ZentaoClient(config));
  const server = createServer(domain, { enableWrite: true });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "zentao-write-test", version: "0.0.0" });

  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    for (const body of [{ title: "x" }, { productID: 1, title: "x", openedBuild: "trunk" }]) {
      const invalid = await client.callTool({
        name: "zentao_api_write",
        arguments: { endpoint: "bugs.create", body },
      });
      expect(invalid.isError).toBe(true);
    }
    const sensitive = await client.callTool({
      name: "zentao_api_write",
      arguments: {
        endpoint: "bugs.create",
        body: { productID: 1, openedBuild: ["trunk"], title: "x", password: "hide-me" },
      },
    });
    expect(JSON.stringify(sensitive)).not.toContain("hide-me");
    const dryRun = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_api_write",
          arguments: {
            endpoint: "bugs.create",
            body: { title: "x", productID: 1, openedBuild: ["trunk"] },
          },
        }),
      ),
    ) as { dryRun: boolean; previewId: string; path: string };
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.path).toBe("/bugs");
    expect(writeCalls).toBe(0);

    const executed = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_api_write",
          arguments: {
            endpoint: "bugs.create",
            body: { title: "x", productID: 1, openedBuild: ["trunk"] },
            previewId: dryRun.previewId,
            confirm: true,
          },
        }),
      ),
    ) as { data: { id?: string } };
    expect(executed.data.id).toBe("99");
    expect(writeCalls).toBe(1);
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

function textOf(result: unknown): string {
  const content = isRecord(result) ? result.content : undefined;
  const block = Array.isArray(content) ? content[0] : undefined;
  if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string") {
    throw new Error("expected text content");
  }
  return block.text;
}

test("解决 Bug 时目标变化使旧预览失效，重新确认后回读远端状态", async () => {
  const map = new Map(routes);
  let writes = 0,
    status = "active",
    title = "旧标题";
  map.set("/bugs/9", () =>
    Response.json({
      status: "success",
      bug: {
        id: "9",
        title,
        status,
        assignedTo: "me",
        resolution: status === "resolved" ? "fixed" : "",
      },
    }),
  );
  map.set("/bugs/9/resolve", async (_url, req) => {
    const body = (await req.json()) as { resolution: string };
    if (body.resolution !== "fixed") return Response.json({ status: "fail" });
    writes++;
    status = "resolved";
    return Response.json({ status: "success", id: 9 });
  });
  const mock = startMock(map);
  const domain = new ZentaoDomain(
    new ZentaoClient({
      baseUrl: mock.baseUrl,
      token: "test",
      account: "me",
      webUrl: "https://test.example",
      timeoutMs: 5000,
      concurrency: 2,
    }),
  );
  const server = createServer(domain, { enableWrite: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "zentao-workflow", version: "1" });
  const resolve = async (previewId?: unknown) =>
    client.callTool({
      name: "zentao_resolve_bug",
      arguments: { id: 9, resolution: "fixed", previewId, confirm: !!previewId },
    });
  try {
    await Promise.all([server.connect(b), client.connect(a)]);
    const first = await resolve();
    expect(first.structuredContent).toMatchObject({
      expectedStatus: "resolved",
      before: { title },
    });
    title = "远程修改";
    expect(
      (await resolve((first.structuredContent as Record<string, unknown>).previewId)).isError,
    ).toBe(true);
    expect(writes).toBe(0);
    const next = await resolve();
    const result = await resolve((next.structuredContent as Record<string, unknown>).previewId);
    expect(result.structuredContent).toMatchObject({
      after: { status: "resolved", title },
      partial: false,
    });
    expect(writes).toBe(1);
    const view = await client.callTool({
      name: "zentao_work_overview",
      arguments: { date: "2026-12-24" },
    });
    expect(view.structuredContent).toMatchObject({ day: "2026-12-24", timezone: "Asia/Shanghai" });
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});
