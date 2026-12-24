import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { isRecord, ZentaoClient } from "zentao-client";
import { ZentaoDomain } from "../src/client/domain.ts";
import type { ZentaoConfig } from "../src/config.ts";
import { createServer } from "../src/server.ts";
import { type Route, startMock } from "./mock.ts";

const writeHits = { count: 0 };

const pager = { recTotal: 1, recPerPage: 20, pageTotal: 1, pageID: 1 };

function ok(data: Record<string, unknown>): Response {
  return Response.json({ status: "success", ...data });
}

function writeOk(data: Record<string, unknown>): Route {
  return () => {
    writeHits.count += 1;
    return ok(data);
  };
}

function byMethod(handlers: Record<string, Route>): Route {
  return (url, request) => {
    const handler = handlers[request.method];
    if (!handler) {
      return Response.json(
        { status: "fail", message: `unexpected ${request.method} ${url.pathname}` },
        { status: 405 },
      );
    }
    return handler(url, request);
  };
}

const routes = new Map<string, Route>([
  [
    "/executions/1/tasks",
    () =>
      ok({
        tasks: [{ id: "5", name: "修复登录", status: "doing", assignedTo: "me", execution: "1" }],
        pager,
      }),
  ],
  [
    "/projects/7/executions",
    () =>
      ok({
        executions: [{ id: "1", name: "一期", status: "doing", project: "7" }],
        pager,
      }),
  ],
  [
    "/programs/1/products",
    () => ok({ products: [{ id: "10", name: "主产品", status: "normal" }], pager }),
  ],
  [
    "/programs/1/projects",
    () => ok({ projects: [{ id: "7", name: "项目", status: "doing" }], pager }),
  ],
  [
    "/products/10/projects",
    () => Response.json({ page: 1, total: 1, limit: 20, projects: [{ id: 7, name: "项目" }] }),
  ],
  [
    "/products/10/bugs",
    () =>
      ok({
        bugs: [{ id: "9", title: "登录报错", status: "active", assignedTo: "me", product: "10" }],
        pager,
      }),
  ],
  [
    "/meetings",
    byMethod({
      GET: () => ok({ meetings: [{ id: 61, name: "迭代评审", status: "wait" }], pager }),
      POST: writeOk({ id: 62, name: "评审会" }),
    }),
  ],
  [
    "/meetings/61",
    byMethod({
      GET: () => ok({ meeting: { id: 61, name: "迭代评审" } }),
      PUT: writeOk({ id: 61, name: "迭代评审改期" }),
      DELETE: writeOk({ id: 61 }),
    }),
  ],
  ["/meetings/61/minutes", byMethod({ PUT: writeOk({ id: 61, minutes: "已评审" }) })],
  [
    "/projects/7/meetings",
    () => ok({ meetings: [{ id: 61, name: "迭代评审", project: 7 }], pager }),
  ],
  [
    "/executions/1/meetings",
    () => ok({ meetings: [{ id: 61, name: "迭代评审", execution: 1 }], pager }),
  ],
  [
    "/doc/docs/4",
    byMethod({
      GET: () => ok({ id: 4, title: "登录说明", content: "先打开登录页" }),
      PUT: writeOk({ id: 4, title: "登录说明修订" }),
      DELETE: writeOk({ id: 4 }),
    }),
  ],
  ["/doc/product/spaces", () => ok({ spaces: [{ id: 10, name: "主产品空间" }] })],
  ["/doc/product/spaces/10/libs/2/docs", byMethod({ POST: writeOk({ id: 5, title: "新文档" }) })],
  [
    "/projects/7/members",
    byMethod({
      GET: () => ok({ members: [{ account: "me", role: "PM" }] }),
      PUT: writeOk({ members: [{ account: "me", role: "PM" }] }),
    }),
  ],
  [
    "/executions/1/members",
    byMethod({
      GET: () => ok({ members: [{ account: "me", role: "开发" }] }),
      PUT: writeOk({ members: [{ account: "me", role: "开发" }] }),
    }),
  ],
  ["/projects/team", () => ok({ members: [{ account: "me", role: "PM" }] })],
  ["/executions/team", () => ok({ members: [{ account: "me", role: "开发" }] })],
  ["/products/10/close", byMethod({ POST: writeOk({ id: 10, closed: true }) })],
  ["/projects/7/close", byMethod({ POST: writeOk({ id: 7, closed: true }) })],
  ["/executions/1/close", byMethod({ POST: writeOk({ id: 1, closed: true }) })],
  [
    "/products/10/story/modules",
    byMethod({
      GET: () => ok({ modules: [{ id: 3, name: "登录模块" }] }),
      POST: writeOk({ id: 4, name: "新模块" }),
    }),
  ],
  [
    "/story/modules/3",
    byMethod({
      PUT: writeOk({ id: 3, name: "登录模块改名" }),
      DELETE: writeOk({ id: 3 }),
    }),
  ],
  ["/feedbacks/8/bugs", byMethod({ POST: writeOk({ id: 19, title: "反馈转出的 Bug" }) })],
  ["/tickets/9/stories", byMethod({ POST: writeOk({ id: 29, title: "工单转出的需求" }) })],
  ["/my/tasks", () => ok({ tasks: [{ id: 5, name: "修复登录" }], pager })],
  ["/my/bugs", () => ok({ bugs: [{ id: 9, title: "登录报错" }], pager })],
  ["/my/activity/tasks", () => ok({ tasks: [{ id: 5, name: "修复登录" }], pager })],
  [
    "/workflows",
    byMethod({
      GET: () => ok({ workflows: [{ id: 1, name: "请假", module: "leave" }] }),
      POST: writeOk({ id: 2, name: "报销", module: "expense" }),
    }),
  ],
  ["/auditplans/11", () => ok({ id: 11, name: "质量保证计划" })],
  ["/ncs/12", () => ok({ id: 12, title: "不符合项" })],
  ["/opportunities/13", () => ok({ id: 13, name: "机会" })],
  ["/deliverables/14", () => ok({ id: 14, name: "交付物" })],
  ["/baselines/15", () => ok({ id: 15, name: "基线" })],
  ["/changes/16", () => ok({ id: 16, name: "变更" })],
  ["/relations/bug/9", () => ok({ relations: [{ objectType: "story", objectID: 21 }] })],
  ["/weeklies", () => ok({ weeklies: [{ id: 17, weekStart: "2026-12-21" }] })],
  ["/resourcecalendars", () => ok({ calendars: [{ account: "me", hours: 8 }] })],
]);

test("calls scoped list and OpenAPI read tools against mock routes", async () => {
  const session = await startSession(false);
  try {
    expect(session.mock.baseUrl.startsWith("http://127.0.0.1:")).toBe(true);

    const executionTasks = await callOk(session.client, "zentao_list_tasks", {
      executionId: 1,
      limit: 5,
    });
    expect(itemsOf(executionTasks)[0]?.title).toBe("修复登录");

    const projectExecutions = await callOk(session.client, "zentao_list_project_executions", {
      projectId: 7,
      limit: 5,
    });
    expect(itemsOf(projectExecutions)[0]?.name).toBe("一期");

    const programProducts = await callOk(session.client, "zentao_list_program_products", {
      programId: 1,
      limit: 5,
    });
    expect(itemsOf(programProducts)[0]?.name).toBe("主产品");

    const programProjects = await callOk(session.client, "zentao_list_program_projects", {
      programId: 1,
      limit: 5,
    });
    expect(itemsOf(programProjects)[0]?.name).toBe("项目");

    const productProjects = await callOk(session.client, "zentao_list_product_projects", {
      productId: 10,
      limit: 5,
    });
    expect(itemsOf(productProjects)[0]?.name).toBe("项目");

    const productBugs = await callOk(session.client, "zentao_list_product_bugs", {
      productId: 10,
      limit: 5,
    });
    expect(itemsOf(productBugs)[0]?.title).toBe("登录报错");

    const curatedMeeting = await callOk(session.client, "zentao_get_meeting", { id: 61 });
    expect(recordOf(curatedMeeting.meeting)?.name ?? curatedMeeting.name).toBe("迭代评审");

    const meetings = await callOk(session.client, "zentao_get_meetings", {});
    expect(firstNamed(meetings.meetings)).toBe("迭代评审");

    const meeting = await callOk(session.client, "zentao_get_meetings_id", { meetingID: 61 });
    expect(recordOf(meeting.meeting)?.name).toBe("迭代评审");

    const projectMeetings = await callOk(session.client, "zentao_get_projects_id_meetings", {
      projectID: 7,
    });
    expect(firstNamed(projectMeetings.meetings)).toBe("迭代评审");

    const executionMeetings = await callOk(session.client, "zentao_get_executions_id_meetings", {
      executionID: 1,
    });
    expect(firstNamed(executionMeetings.meetings)).toBe("迭代评审");

    const doc = await callOk(session.client, "zentao_get_doc_docs_id", { docID: 4 });
    expect(doc.title).toBe("登录说明");
    expect(doc.content).toBe("先打开登录页");

    const spaces = await callOk(session.client, "zentao_get_doc_product_spaces", {});
    expect(firstNamed(spaces.spaces)).toBe("主产品空间");

    const projectMembers = await callOk(session.client, "zentao_get_projects_id_members", {
      projectID: 7,
    });
    expect(firstAccount(projectMembers.members)).toBe("me");

    const executionMembers = await callOk(session.client, "zentao_get_executions_id_members", {
      executionID: 1,
    });
    expect(firstAccount(executionMembers.members)).toBe("me");

    const projectTeam = await callOk(session.client, "zentao_get_projects_team", {
      query: { projectID: 7 },
    });
    expect(firstAccount(projectTeam.members)).toBe("me");

    const executionTeam = await callOk(session.client, "zentao_get_executions_team", {
      query: { executionID: 1 },
    });
    expect(firstAccount(executionTeam.members)).toBe("me");

    const modules = await callOk(session.client, "zentao_get_products_id_story_modules", {
      productID: 10,
    });
    expect(firstNamed(modules.modules)).toBe("登录模块");

    const myTasks = await callOk(session.client, "zentao_get_my_tasks", {});
    expect(firstNamed(myTasks.tasks)).toBe("修复登录");

    const myBugs = await callOk(session.client, "zentao_get_my_bugs", {});
    expect(firstTitle(myBugs.bugs)).toBe("登录报错");

    const myActivity = await callOk(session.client, "zentao_get_my_activity_tasks", {});
    expect(firstNamed(myActivity.tasks)).toBe("修复登录");

    const workflows = await callOk(session.client, "zentao_get_workflows", {});
    expect(firstNamed(workflows.workflows)).toBe("请假");

    const audit = await callOk(session.client, "zentao_get_auditplans_id", { auditplanID: 11 });
    expect(audit.name).toBe("质量保证计划");

    const nc = await callOk(session.client, "zentao_get_ncs_id", { ncID: 12 });
    expect(nc.title).toBe("不符合项");

    const opportunity = await callOk(session.client, "zentao_get_opportunities_id", {
      opportunityID: 13,
    });
    expect(opportunity.name).toBe("机会");

    const deliverable = await callOk(session.client, "zentao_get_deliverables_id", {
      deliverableID: 14,
    });
    expect(deliverable.name).toBe("交付物");

    const baseline = await callOk(session.client, "zentao_get_baselines_id", { baselineID: 15 });
    expect(baseline.name).toBe("基线");

    const change = await callOk(session.client, "zentao_get_changes_id", { changeID: 16 });
    expect(change.name).toBe("变更");

    const relations = await callOk(session.client, "zentao_get_relations_id_id", {
      objectType: "bug",
      objectID: 9,
    });
    expect(Array.isArray(relations.relations)).toBe(true);

    const weeklies = await callOk(session.client, "zentao_get_weeklies", {
      query: { projectID: 7 },
    });
    expect(Array.isArray(weeklies.weeklies)).toBe(true);

    const calendars = await callOk(session.client, "zentao_get_resourcecalendars", {});
    expect(Array.isArray(calendars.calendars)).toBe(true);
  } finally {
    await session.close();
  }
});

test("dry-runs and executes OpenAPI write tools when write is enabled", async () => {
  writeHits.count = 0;
  const session = await startSession(true);
  try {
    const writes: Array<{ name: string; args: Record<string, unknown> }> = [
      { name: "zentao_post_meetings", args: { body: { name: "评审会", project: 7 } } },
      { name: "zentao_put_meetings_id", args: { meetingID: 61, body: { name: "迭代评审改期" } } },
      { name: "zentao_delete_meetings_id", args: { meetingID: 61 } },
      {
        name: "zentao_put_meetings_id_minutes",
        args: { meetingID: 61, body: { minutes: "已评审" } },
      },
      {
        name: "zentao_put_doc_docs_id",
        args: { docID: 4, body: { title: "登录说明修订", content: "修订正文" } },
      },
      { name: "zentao_delete_doc_docs_id", args: { docID: 4 } },
      {
        name: "zentao_post_doc_product_spaces_id_libs_id_docs",
        args: {
          productID: 10,
          libID: 2,
          body: { title: "新文档", content: "正文" },
        },
      },
      {
        name: "zentao_put_projects_id_members",
        args: { projectID: 7, body: { account: ["me"] } },
      },
      {
        name: "zentao_put_executions_id_members",
        args: { executionID: 1, body: { account: ["me"] } },
      },
      { name: "zentao_post_products_id_close", args: { productID: 10, body: { comment: "关闭" } } },
      {
        name: "zentao_post_projects_id_close",
        args: { projectID: 7, body: { realEnd: "2026-12-24" } },
      },
      {
        name: "zentao_post_executions_id_close",
        args: { executionID: 1, body: { realEnd: "2026-12-24" } },
      },
      {
        name: "zentao_post_products_id_story_modules",
        args: { productID: 10, body: { name: "新模块" } },
      },
      {
        name: "zentao_put_story_modules_id",
        args: { moduleID: 3, body: { name: "登录模块改名" } },
      },
      { name: "zentao_delete_story_modules_id", args: { moduleID: 3 } },
      {
        name: "zentao_post_feedbacks_id_bugs",
        args: {
          feedbackID: 8,
          body: { productID: 10, title: "反馈转出的 Bug", openedBuild: ["trunk"] },
        },
      },
      {
        name: "zentao_post_tickets_id_stories",
        args: { ticketID: 9, body: { productID: 10, title: "工单转出的需求" } },
      },
      { name: "zentao_post_workflows", args: { body: { module: "expense", name: "报销" } } },
    ];

    for (const item of writes) {
      const dryRun = await callOk(session.client, item.name, item.args);
      expect(dryRun.dryRun).toBe(true);
    }
    expect(writeHits.count).toBe(0);

    for (const item of writes) {
      const executed = await callOk(session.client, item.name, { ...item.args, confirm: true });
      expect(executed.dryRun).toBeUndefined();
      expect(executed.status).toBe("success");
    }
    expect(writeHits.count).toBe(writes.length);
  } finally {
    await session.close();
  }
});

test("rejects OpenAPI write tools when write is disabled", async () => {
  writeHits.count = 0;
  const session = await startSession(false);
  try {
    const blocked = [
      { name: "zentao_post_meetings", args: { body: { name: "评审会" }, confirm: true } },
      { name: "zentao_put_doc_docs_id", args: { docID: 4, body: { title: "x" }, confirm: true } },
      {
        name: "zentao_put_projects_id_members",
        args: { projectID: 7, body: { account: ["me"] }, confirm: true },
      },
      { name: "zentao_post_products_id_close", args: { productID: 10, confirm: true } },
      {
        name: "zentao_post_products_id_story_modules",
        args: { productID: 10, body: { name: "新模块" }, confirm: true },
      },
      {
        name: "zentao_post_feedbacks_id_bugs",
        args: { feedbackID: 8, body: { productID: 10, title: "x" }, confirm: true },
      },
      {
        name: "zentao_post_workflows",
        args: { body: { module: "expense", name: "报销" }, confirm: true },
      },
    ];

    for (const item of blocked) {
      const result = await session.client.callTool({ name: item.name, arguments: item.args });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("ZENTAO_ENABLE_WRITE");
    }
    expect(writeHits.count).toBe(0);
  } finally {
    await session.close();
  }
});

async function startSession(enableWrite: boolean) {
  const mock = startMock(routes);
  const config: ZentaoConfig = {
    baseUrl: mock.baseUrl,
    token: "tkn",
    account: "me",
    webUrl: "https://zentao.example",
    timeoutMs: 5_000,
    concurrency: 2,
    enableWrite,
  };
  const domain = new ZentaoDomain(new ZentaoClient(config));
  const server = createServer(domain, { enableWrite });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "zentao-openapi-test", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    mock,
    client,
    async close() {
      await client.close();
      await server.close();
      mock.server.stop(true);
    },
  };
}

async function callOk(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    throw new Error(`${name} failed: ${textOf(result)}`);
  }
  return JSON.parse(textOf(result)) as Record<string, unknown>;
}

function textOf(result: unknown): string {
  const content = isRecord(result) ? result.content : undefined;
  const block = Array.isArray(content) ? content[0] : undefined;
  if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string") {
    throw new Error("expected text content");
  }
  return block.text;
}

function itemsOf(value: Record<string, unknown>): Array<Record<string, unknown>> {
  return Array.isArray(value.items) ? value.items.filter(isRecord) : [];
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function firstNamed(value: unknown): unknown {
  const first = Array.isArray(value) ? value[0] : undefined;
  return isRecord(first) ? first.name : undefined;
}

function firstTitle(value: unknown): unknown {
  const first = Array.isArray(value) ? value[0] : undefined;
  return isRecord(first) ? first.title : undefined;
}

function firstAccount(value: unknown): unknown {
  const first = Array.isArray(value) ? value[0] : undefined;
  return isRecord(first) ? first.account : undefined;
}
