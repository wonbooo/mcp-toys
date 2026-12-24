import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { isRecord, ZentaoClient } from "zentao-client";
import { ZentaoDomain } from "../src/client/domain.ts";
import type { ZentaoConfig } from "../src/config.ts";
import { createServer } from "../src/server.ts";
import { type Route, startMock } from "./mock.ts";

let writeCalls = 0;
let buildWrites = 0;
let deleteCalls = 0;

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
  [
    "/user",
    () =>
      Response.json({
        profile: { id: 1, account: "me", realname: "我", dept: 2 },
      }),
  ],
  [
    "/products/10/stories",
    () =>
      Response.json({
        status: "success",
        stories: [
          { id: "21", title: "登录需求", status: "active", assignedTo: "me", product: "10" },
        ],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/stories/21",
    () =>
      Response.json({
        status: "success",
        story: { id: "21", title: "登录需求", spec: "作为用户我要登录", assignedTo: "me" },
        actions: [{ actor: "me", action: "commented", date: "2026-12-01", comment: "请评审" }],
      }),
  ],
  ["/projects/7", () => Response.json({ id: 7, name: "项目", status: "doing", PM: "me" })],
  [
    "/files/3/read",
    () =>
      new Response("file-bytes", {
        headers: {
          "content-type": "text/plain",
          "content-disposition": 'attachment; filename="a.txt"',
        },
      }),
  ],
  ["/files/3", () => Response.json({ status: "success", id: 3, title: "a.txt" })],
  [
    "/programs",
    () =>
      Response.json({
        status: "success",
        programs: [{ id: "1", name: "项目集A", status: "doing" }],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/programs/1",
    () =>
      Response.json({ status: "success", program: { id: "1", name: "项目集A", status: "doing" } }),
  ],
  ["/actions", () => Response.json({ status: "fail", message: "no comment api" }, { status: 404 })],
  ["/comments", () => Response.json({ status: "fail", message: "missing" }, { status: 404 })],
  [
    "/docs",
    () =>
      Response.json({
        docs: [{ id: 4, title: "登录说明", lib: 2, type: "text", status: "normal", addedBy: "me" }],
      }),
  ],
  [
    "/docs/4",
    () =>
      Response.json({
        id: 4,
        title: "登录说明",
        lib: 2,
        type: "text",
        status: "normal",
        addedBy: "me",
        content: "先打开登录页",
      }),
  ],
  [
    "/doclibs",
    () =>
      Response.json({
        libs: [{ id: 2, name: "产品文档" }],
      }),
  ],
  [
    "/builds",
    (_url, request) => {
      if (request.method === "POST") {
        buildWrites += 1;
        return Response.json({ status: "success", id: "8" });
      }
      return Response.json({ status: "success", builds: [] });
    },
  ],
  [
    "/builds/8",
    (_url, request) => {
      if (request.method === "PUT" || request.method === "DELETE") {
        buildWrites += 1;
        return Response.json({ status: "success", id: "8" });
      }
      return Response.json({ status: "success", build: { id: "8", name: "v1.0" } });
    },
  ],
  [
    "/tasks/5",
    (_url, request) => {
      if (request.method === "DELETE") {
        deleteCalls += 1;
        return Response.json({ status: "success" });
      }
      return Response.json({
        status: "success",
        task: {
          id: "5",
          name: "修复登录",
          status: "doing",
          assignedTo: "me",
          desc: "复现步骤：打开登录页",
        },
        actions: [{ actor: "me", action: "opened", date: "2026-11-01 10:00:00", comment: "创建" }],
      });
    },
  ],
  [
    "/todos/12",
    (_url, request) => {
      if (request.method === "DELETE") {
        deleteCalls += 1;
        return Response.json({ status: "success" });
      }
      if (request.method === "PUT") {
        writeCalls += 1;
        return Response.json({ id: 12, name: "写周报", status: "wait" });
      }
      return Response.json({ id: 12, name: "写周报", status: "wait", desc: "周五提交" });
    },
  ],
  ["/tasks/5/estimate", () => Response.json({ effort: [{ id: 1, consumed: 2, work: "修登录" }] })],
  [
    "/projects/7/issues",
    (_url, request) => {
      if (request.method === "POST") {
        writeCalls += 1;
        return Response.json({ id: 31, title: "接口超时", type: "bug", severity: 3 });
      }
      return Response.json({
        page: 1,
        total: 1,
        limit: 20,
        issues: [{ id: 31, title: "接口超时", type: "bug", status: "active", assignedTo: "me" }],
      });
    },
  ],
  [
    "/issues/31",
    (_url, request) => {
      if (request.method === "PUT" || request.method === "DELETE") {
        writeCalls += 1;
        return Response.json({ id: 31, title: "接口超时", status: "success" });
      }
      return Response.json({
        id: 31,
        title: "接口超时",
        type: "bug",
        status: "active",
        desc: "登录接口超时",
      });
    },
  ],
  [
    "/projects/7/risks",
    () =>
      Response.json({
        page: 1,
        total: 1,
        limit: 20,
        risks: [{ id: 41, name: "进度延误", status: "active", assignedTo: "me" }],
      }),
  ],
  [
    "/risks/41",
    () => Response.json({ id: 41, name: "进度延误", status: "active", prevention: "加人" }),
  ],
  [
    "/products/10/testsuites",
    () =>
      Response.json({
        page: 1,
        total: 1,
        limit: 20,
        testsuites: [{ id: 51, name: "登录套件", type: "public", product: 10 }],
      }),
  ],
  [
    "/testsuites/51",
    () => Response.json({ id: 51, name: "登录套件", type: "public", testcases: [] }),
  ],
  ["/departments/2", () => Response.json({ id: 2, name: "研发", parent: 0, manager: "me" })],
  [
    "/projects/7/meetings",
    () =>
      Response.json({
        status: "success",
        page: 1,
        total: 1,
        limit: 20,
        meetings: [{ id: 61, name: "迭代评审", status: "wait", project: 7 }],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/meetings/61",
    () => Response.json({ status: "success", meeting: { id: 61, name: "迭代评审" } }),
  ],
  [
    "/projects/7/executions",
    () =>
      Response.json({
        status: "success",
        executions: [{ id: "1", name: "一期", status: "doing", project: "7" }],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/programs/1/products",
    () =>
      Response.json({
        status: "success",
        products: [{ id: "10", name: "主产品", status: "normal" }],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/programs/1/projects",
    () =>
      Response.json({
        status: "success",
        projects: [{ id: "7", name: "项目", status: "doing" }],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/products/10/projects",
    () =>
      Response.json({
        page: 1,
        total: 1,
        limit: 20,
        projects: [{ id: 7, name: "项目", status: "doing" }],
      }),
  ],
  [
    "/projects/7/bugs",
    () =>
      Response.json({
        status: "success",
        bugs: [
          {
            id: "9",
            title: "登录报错",
            status: "active",
            pri: "1",
            assignedTo: "me",
            product: "10",
            project: "7",
          },
        ],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/executions/1/bugs",
    () =>
      Response.json({
        status: "success",
        bugs: [
          {
            id: "9",
            title: "登录报错",
            status: "active",
            pri: "1",
            assignedTo: "me",
            product: "10",
            project: "7",
            execution: "1",
          },
        ],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      }),
  ],
  [
    "/projects/7/releases",
    (_url, request) => {
      if (request.method === "POST") {
        writeCalls += 1;
        return Response.json({ id: 71, name: "1.0", date: "2026-12-24", project: 7 });
      }
      return Response.json({
        page: 1,
        total: 1,
        limit: 20,
        releases: [{ id: 71, name: "1.0", status: "normal", project: 7, product: 10 }],
      });
    },
  ],
  [
    "/todos",
    (_url, request) => {
      if (request.method === "POST") {
        writeCalls += 1;
        return Response.json({ id: 13, name: "新待办" });
      }
      return Response.json({
        page: 1,
        total: 1,
        limit: 20,
        todos: [{ id: 12, name: "写周报", status: "wait" }],
      });
    },
  ],
  [
    "/todos/12/finish",
    () => {
      writeCalls += 1;
      return Response.json({ id: 12, name: "写周报", status: "done" });
    },
  ],
  [
    "/repos",
    () =>
      Response.json({
        page: 1,
        total: 1,
        limit: 20,
        repos: [{ id: 71, name: "mcp-toys" }],
      }),
  ],
  ["/repos/rules", () => Response.json([{ id: 1, name: "protect-main" }])],
  [
    "/jobs",
    () =>
      Response.json({
        page: 1,
        total: 1,
        limit: 20,
        jobs: [{ id: 81, name: "nightly" }],
      }),
  ],
  [
    "/programs/1/stakeholders",
    () =>
      Response.json({
        page: 1,
        total: 1,
        limit: 20,
        stakeholders: [{ id: 91, account: "me", role: "po" }],
      }),
  ],
  [
    "/users",
    (_url, request) => {
      if (request.method === "POST") {
        writeCalls += 1;
        return Response.json({ status: "success", id: "5", account: "newbie" });
      }
      return Response.json({
        status: "success",
        users: [{ id: "1", account: "me", realname: "我" }],
        pager: { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 },
      });
    },
  ],
  [
    "/users/5",
    (_url, request) => {
      if (request.method === "PUT") {
        writeCalls += 1;
        return Response.json({ status: "success", id: "5", realname: "新人" });
      }
      return Response.json({ status: "success", user: { id: "5", account: "newbie" } });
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
    const names = tools.tools.map((tool) => tool.name);
    expect(names).toHaveLength(462);
    for (const name of [
      "zentao_api_read",
      "zentao_api_write",
      "zentao_get_bug",
      "zentao_get_task",
      "zentao_list_endpoints",
      "zentao_list_executions",
      "zentao_list_my_bugs",
      "zentao_list_my_tasks",
      "zentao_list_products",
      "zentao_list_projects",
      "zentao_whoami",
      "zentao_list_stories",
      "zentao_get_story",
      "zentao_list_plans",
      "zentao_list_releases",
      "zentao_list_testcases",
      "zentao_list_users",
      "zentao_get_project",
      "zentao_list_comments",
      "zentao_read_file",
      "zentao_create_task",
      "zentao_resolve_bug",
      "zentao_upload_file",
      "zentao_list_programs",
      "zentao_get_program",
      "zentao_list_epics",
      "zentao_list_requirements",
      "zentao_list_feedbacks",
      "zentao_list_tickets",
      "zentao_list_systems",
      "zentao_create_product",
      "zentao_create_project",
      "zentao_create_execution",
      "zentao_unlink_plan_stories",
      "zentao_link_plan_bugs",
      "zentao_assign_feedback",
      "zentao_rename_file",
      "zentao_delete_file",
      "zentao_download_file",
      "zentao_list_docs",
      "zentao_get_doc",
      "zentao_search",
      "zentao_effort_stats",
      "zentao_create_build",
      "zentao_update_build",
      "zentao_delete_task",
      "zentao_delete_bug",
      "zentao_delete_todo",
      "zentao_list_issues",
      "zentao_get_issue",
      "zentao_create_issue",
      "zentao_list_risks",
      "zentao_list_testsuites",
      "zentao_get_department",
      "zentao_list_meetings",
      "zentao_get_todo",
      "zentao_create_todo",
      "zentao_finish_todo",
      "zentao_activate_todo",
      "zentao_create_user",
      "zentao_update_user",
      "zentao_list_repos",
      "zentao_list_jobs",
      "zentao_list_stakeholders",
      "zentao_assign_bug",
      "zentao_activate_feedback",
      "zentao_activate_ticket",
      "zentao_list_project_bugs",
      "zentao_list_execution_bugs",
      "zentao_list_project_releases",
      "zentao_create_project_release",
      "zentao_list_tasks",
      "zentao_list_project_executions",
      "zentao_list_program_products",
      "zentao_list_program_projects",
      "zentao_list_product_projects",
      "zentao_list_product_bugs",
      "zentao_get_meeting",
      "zentao_get_meetings_id",
      "zentao_post_meetings",
      "zentao_get_doc_docs_id",
      "zentao_get_projects_id_members",
      "zentao_post_products_id_close",
      "zentao_get_my_tasks",
    ]) {
      expect(names).toContain(name);
    }
    expect(names).not.toContain("zentao_update_testsuite");
    expect(names).not.toContain("zentao_create_department");

    const whoami = JSON.parse(
      textOf(await client.callTool({ name: "zentao_whoami", arguments: {} })),
    ) as { account: string | null; authenticated: boolean };
    expect(whoami.account).toBe("me");
    expect(whoami.authenticated).toBe(true);
    expect((whoami as { profile?: { realname?: string } }).profile?.realname).toBe("我");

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

    const blockedBuild = await client.callTool({
      name: "zentao_create_build",
      arguments: {
        executionId: 1,
        productId: 10,
        name: "v1.0",
        system: 1,
        builder: "me",
        date: "2026-12-24",
        confirm: true,
      },
    });
    expect(blockedBuild.isError).toBe(true);
    expect(textOf(blockedBuild)).toContain("ZENTAO_ENABLE_WRITE");

    const blockedDelete = await client.callTool({
      name: "zentao_delete_task",
      arguments: { id: 5, confirm: true },
    });
    expect(blockedDelete.isError).toBe(true);
    expect(textOf(blockedDelete)).toContain("ZENTAO_ENABLE_WRITE");

    const stories = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_stories",
          arguments: { productId: 10, limit: 5 },
        }),
      ),
    ) as { items: Array<{ title?: string; url?: string }> };
    expect(stories.items[0]?.title).toBe("登录需求");
    expect(stories.items[0]?.url).toBe("https://zentao.example/story-view-21.html");

    const comments = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_comments",
          arguments: { objectType: "story", id: 21 },
        }),
      ),
    ) as { items: Array<{ comment?: string }> };
    expect(comments.items[0]?.comment).toBe("请评审");

    const project = JSON.parse(
      textOf(await client.callTool({ name: "zentao_get_project", arguments: { id: 7 } })),
    ) as { name?: string; source?: string };
    expect(project.name).toBe("项目");
    expect(project.source).toBe("v2");

    const file = JSON.parse(
      textOf(await client.callTool({ name: "zentao_read_file", arguments: { id: 3 } })),
    ) as { contentBase64?: string; filename?: string };
    expect(file.filename).toBe("a.txt");
    expect(Buffer.from(file.contentBase64 ?? "", "base64").toString()).toBe("file-bytes");

    const programs = JSON.parse(
      textOf(await client.callTool({ name: "zentao_list_programs", arguments: { limit: 5 } })),
    ) as { items: Array<{ name?: string }> };
    expect(programs.items[0]?.name).toBe("项目集A");

    const issues = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_issues",
          arguments: { projectId: 7, limit: 5 },
        }),
      ),
    ) as { items: Array<{ title?: string }>; source?: string };
    expect(issues.source).toBe("v1");
    expect(issues.items[0]?.title).toBe("接口超时");

    const issue = JSON.parse(
      textOf(await client.callTool({ name: "zentao_get_issue", arguments: { id: 31 } })),
    ) as { title?: string; desc?: string };
    expect(issue.desc).toBe("登录接口超时");

    const v1Read = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_api_read",
          arguments: { endpoint: "v1.issues.get", pathParams: { issueID: 31 } },
        }),
      ),
    ) as { data: { title?: string } };
    expect(v1Read.data.title).toBe("接口超时");

    const risks = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_risks",
          arguments: { projectId: 7, limit: 5 },
        }),
      ),
    ) as { items: Array<{ name?: string }> };
    expect(risks.items[0]?.name).toBe("进度延误");

    const suites = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_testsuites",
          arguments: { productId: 10, limit: 5 },
        }),
      ),
    ) as { items: Array<{ name?: string }> };
    expect(suites.items[0]?.name).toBe("登录套件");

    const department = JSON.parse(
      textOf(await client.callTool({ name: "zentao_get_department", arguments: { id: 2 } })),
    ) as { name?: string };
    expect(department.name).toBe("研发");

    const meetings = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_meetings",
          arguments: { projectId: 7, limit: 5 },
        }),
      ),
    ) as { items: Array<{ name?: string }> };
    expect(meetings.items[0]?.name).toBe("迭代评审");

    const projectBugs = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_project_bugs",
          arguments: { projectId: 7, limit: 5 },
        }),
      ),
    ) as { items: Array<{ title?: string }> };
    expect(projectBugs.items[0]?.title).toBe("登录报错");

    const executionTasks = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_tasks",
          arguments: { executionId: 1, limit: 5 },
        }),
      ),
    ) as { items: Array<{ title?: string }> };
    expect(executionTasks.items[0]?.title).toBe("修复登录");

    const productBugs = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_product_bugs",
          arguments: { productId: 10, limit: 5 },
        }),
      ),
    ) as { items: Array<{ title?: string }> };
    expect(productBugs.items[0]?.title).toBe("登录报错");

    const meeting = JSON.parse(
      textOf(await client.callTool({ name: "zentao_get_meeting", arguments: { id: 61 } })),
    ) as { meeting?: { name?: string }; name?: string };
    expect(meeting.meeting?.name ?? meeting.name).toBe("迭代评审");

    const executionBugs = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_execution_bugs",
          arguments: { executionId: 1, limit: 5 },
        }),
      ),
    ) as { items: Array<{ title?: string }> };
    expect(executionBugs.items[0]?.title).toBe("登录报错");

    const projectReleases = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_project_releases",
          arguments: { projectId: 7, limit: 5 },
        }),
      ),
    ) as { items: Array<{ name?: string }>; source?: string };
    expect(projectReleases.source).toBe("v1");
    expect(projectReleases.items[0]?.name).toBe("1.0");

    const todo = JSON.parse(
      textOf(await client.callTool({ name: "zentao_get_todo", arguments: { id: 12 } })),
    ) as { name?: string; desc?: string };
    expect(todo.name).toBe("写周报");
    expect(todo.desc).toBe("周五提交");

    const repos = JSON.parse(
      textOf(await client.callTool({ name: "zentao_list_repos", arguments: { limit: 5 } })),
    ) as { items: Array<{ name?: string }> };
    expect(repos.items[0]?.name).toBe("mcp-toys");

    const jobs = JSON.parse(
      textOf(await client.callTool({ name: "zentao_list_jobs", arguments: { limit: 5 } })),
    ) as { items: Array<{ name?: string }> };
    expect(jobs.items[0]?.name).toBe("nightly");

    const stakeholders = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_list_stakeholders",
          arguments: { programId: 1, limit: 5 },
        }),
      ),
    ) as { items: Array<{ account?: string }> };
    expect(stakeholders.items[0]?.account).toBe("me");

    const docs = JSON.parse(
      textOf(await client.callTool({ name: "zentao_list_docs", arguments: { libId: 2 } })),
    ) as { items: Array<{ title?: string }>; source?: string };
    expect(docs.source).toBe("v1");
    expect(docs.items[0]?.title).toBe("登录说明");

    const doc = JSON.parse(
      textOf(await client.callTool({ name: "zentao_get_doc", arguments: { id: 4 } })),
    ) as { title?: string; content?: string; source?: string };
    expect(doc.title).toBe("登录说明");
    expect(doc.content).toBe("先打开登录页");
    expect(doc.source).toBe("v1");

    const search = JSON.parse(
      textOf(await client.callTool({ name: "zentao_search", arguments: { keyword: "登录" } })),
    ) as { items: Array<{ title?: string; kind?: string }>; note?: string };
    expect(search.items.some((item) => item.title === "修复登录" && item.kind === "task")).toBe(
      true,
    );
    expect(search.items.some((item) => item.title === "登录报错" && item.kind === "bug")).toBe(
      true,
    );
    expect(search.note).toContain("没有全局搜索接口");

    const effort = JSON.parse(
      textOf(await client.callTool({ name: "zentao_effort_stats", arguments: { taskId: 5 } })),
    ) as { source?: string; effort?: unknown };
    expect(effort.source).toBe("v1");
    expect(Array.isArray(effort.effort)).toBe(true);

    const dir = await mkdtemp(join(tmpdir(), "zentao-mcp-"));
    const savePath = join(dir, "a.txt");
    try {
      const downloaded = JSON.parse(
        textOf(
          await client.callTool({
            name: "zentao_download_file",
            arguments: { id: 3, savePath },
          }),
        ),
      ) as { savePath?: string; size?: number };
      expect(downloaded.savePath).toBe(savePath);
      expect(downloaded.size).toBe(10);
      expect(await readFile(savePath, "utf8")).toBe("file-bytes");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    const resources = await client.listResources();
    expect(resources.resources.some((item) => item.uri === "zentao://whoami")).toBe(true);
    expect(resources.resources.length).toBeGreaterThan(0);
    const templates = await client.listResourceTemplates();
    expect(
      templates.resourceTemplates.some((item) => item.uriTemplate.includes("zentao://task/")),
    ).toBe(true);

    const storyResource = await client.readResource({ uri: "zentao://story/21" });
    expect(storyResource.contents[0] && "text" in storyResource.contents[0]).toBe(true);

    const prompts = await client.listPrompts();
    expect(prompts.prompts.map((item) => item.name).sort()).toEqual([
      "zentao_daily_report",
      "zentao_my_bugs",
      "zentao_triage_bug",
    ]);
  } finally {
    await client.close();
    await server.close();
    mock.server.stop(true);
  }
});

test("gates writes behind ZENTAO_ENABLE_WRITE and confirm", async () => {
  writeCalls = 0;
  buildWrites = 0;
  deleteCalls = 0;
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

    const dryRun = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_api_write",
          arguments: { endpoint: "bugs.create", body: { title: "x" } },
        }),
      ),
    ) as { dryRun: boolean; path: string };
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.path).toBe("/bugs");
    expect(writeCalls).toBe(0);

    const executed = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_api_write",
          arguments: { endpoint: "bugs.create", body: { title: "x" }, confirm: true },
        }),
      ),
    ) as { data: { id?: string } };
    expect(executed.data.id).toBe("99");
    expect(writeCalls).toBe(1);

    const taskDryRun = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_task",
          arguments: { name: "新任务", executionId: 1 },
        }),
      ),
    ) as { dryRun: boolean };
    expect(taskDryRun.dryRun).toBe(true);

    const commentFail = await client.callTool({
      name: "zentao_add_comment",
      arguments: { objectType: "story", id: 21, comment: "x", confirm: true },
    });
    expect(commentFail.isError).toBe(true);
    expect(textOf(commentFail)).toContain("发评论失败");

    const buildDryRun = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_build",
          arguments: {
            executionId: 1,
            productId: 10,
            name: "v1.0",
            system: 1,
            builder: "me",
            date: "2026-12-24",
          },
        }),
      ),
    ) as { dryRun: boolean };
    expect(buildDryRun.dryRun).toBe(true);
    expect(buildWrites).toBe(0);

    const createdBuild = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_build",
          arguments: {
            executionId: 1,
            productId: 10,
            name: "v1.0",
            system: 1,
            builder: "me",
            date: "2026-12-24",
            confirm: true,
          },
        }),
      ),
    ) as { id?: string };
    expect(createdBuild.id).toBe("8");
    expect(buildWrites).toBe(1);

    const updatedBuild = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_update_build",
          arguments: {
            id: 8,
            executionId: 1,
            productId: 10,
            name: "v1.1",
            system: 1,
            builder: "me",
            date: "2026-12-24",
            confirm: true,
          },
        }),
      ),
    ) as { id?: string };
    expect(updatedBuild.id).toBe("8");
    expect(buildWrites).toBe(2);

    const deleteDryRun = JSON.parse(
      textOf(await client.callTool({ name: "zentao_delete_task", arguments: { id: 5 } })),
    ) as { dryRun: boolean };
    expect(deleteDryRun.dryRun).toBe(true);
    expect(deleteCalls).toBe(0);

    const deletedTask = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_delete_task",
          arguments: { id: 5, confirm: true },
        }),
      ),
    ) as { status?: string };
    expect(deletedTask.status).toBe("success");
    expect(deleteCalls).toBe(1);

    const deletedTodo = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_delete_todo",
          arguments: { id: 12, confirm: true },
        }),
      ),
    ) as { status?: string };
    expect(deletedTodo.status).toBe("success");
    expect(deleteCalls).toBe(2);

    const issueDryRun = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_issue",
          arguments: { projectId: 7, type: "bug", title: "接口超时", severity: 3 },
        }),
      ),
    ) as { dryRun: boolean };
    expect(issueDryRun.dryRun).toBe(true);

    const createdIssue = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_issue",
          arguments: {
            projectId: 7,
            type: "bug",
            title: "接口超时",
            severity: 3,
            confirm: true,
          },
        }),
      ),
    ) as { id?: number };
    expect(createdIssue.id).toBe(31);

    const v1Write = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_api_write",
          arguments: {
            endpoint: "v1.issues.update",
            pathParams: { issueID: 31 },
            body: { title: "接口超时" },
            confirm: true,
          },
        }),
      ),
    ) as { data: { id?: number } };
    expect(v1Write.data.id).toBe(31);

    const createdTodo = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_todo",
          arguments: { name: "新待办", confirm: true },
        }),
      ),
    ) as { id?: number };
    expect(createdTodo.id).toBe(13);

    const finishedTodo = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_finish_todo",
          arguments: { id: 12, confirm: true },
        }),
      ),
    ) as { status?: string };
    expect(finishedTodo.status).toBe("done");

    const createdUser = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_user",
          arguments: {
            account: "newbie",
            realname: "新人",
            password: "secret",
            confirm: true,
          },
        }),
      ),
    ) as { id?: string };
    expect(createdUser.id).toBe("5");

    const releaseDryRun = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_project_release",
          arguments: { projectId: 7, name: "1.0", date: "2026-12-24" },
        }),
      ),
    ) as { dryRun: boolean };
    expect(releaseDryRun.dryRun).toBe(true);

    const createdRelease = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_create_project_release",
          arguments: {
            projectId: 7,
            name: "1.0",
            date: "2026-12-24",
            productId: 10,
            confirm: true,
          },
        }),
      ),
    ) as { id?: number };
    expect(createdRelease.id).toBe(71);

    const meetingDryRun = JSON.parse(
      textOf(
        await client.callTool({
          name: "zentao_post_meetings",
          arguments: { body: { name: "评审会" } },
        }),
      ),
    ) as { dryRun: boolean };
    expect(meetingDryRun.dryRun).toBe(true);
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
