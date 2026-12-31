import { expect, test } from "bun:test";
import { demo, exportConfig, services } from "../src/catalog";
import { execute, flows, type Step, shouldRetry } from "../src/flows";
import { serve } from "../src/main";
import { linkedTasks, releaseCheck, reviewSteps } from "../src/results";
import { Runtime } from "../src/runtime";
import { Store } from "../src/store";

test("管理中心仅接受本机授权请求，启动客户端并按元数据审计", async () => {
  const store = new Store(":memory:");
  const app = await serve(store);
  const base = app.server.url.origin;
  const post = (data: object, origin = base, token = app.token) =>
    fetch(`${base}/api`, {
      method: "POST",
      headers: { origin, authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  try {
    expect((await fetch(`${base}/app.js`)).status).toBe(200);
    expect((await post({ op: "list" }, base, "bad")).status).toBe(403);
    expect((await post({ op: "list" }, "https://example.invalid")).status).toBe(403);
    const body = await (await post({ op: "list" })).json();
    expect(body.services).toHaveLength(16);
    const id = "repo-knowledge";
    const setup = { id, p: demo, revision: 1 };
    expect((await (await post({ ...setup, op: "ping" })).json()).configured).toBe(true);
    const query = "订单";
    const data = await (
      await post({
        ...setup,
        op: "call",
        tool: "knowledge_search",
        args: { query },
        job: crypto.randomUUID(),
      })
    ).json();
    expect(data.structuredContent.index.indexed).toBeGreaterThan(0);
    const second = await (
      await post({
        ...setup,
        op: "call",
        tool: "knowledge_search",
        args: { query },
        job: crypto.randomUUID(),
      })
    ).json();
    expect(second.structuredContent.index.reused).toBeGreaterThan(0);
    expect(store.audit(demo, "")).toHaveLength(2);
    expect(JSON.stringify(store.audit(demo, ""))).not.toContain(query);
  } finally {
    await app.close();
  }
}, 30000);
test("连接按项目环境隔离，凭据不落库，拒绝旧版本与生产写入", () => {
  const values = new Map<string, string>();
  const store = new Store(":memory:", {
    read: (k) => values.get(k) ?? null,
    write: (k, v) => {
      values.set(k, v);
    },
    delete: (k) => values.delete(k),
  });
  try {
    const p = { ...demo, name: "demo" };
    const prod = { ...p, environment: "prod" as const };
    const c = store.save(p, "data-check", { DB_URL: "fixture-password" }, false, 0);
    expect(c.stored).toEqual(["DB_URL"]);
    expect(JSON.stringify(exportConfig(p, [c]))).not.toContain("fixture-password");
    expect(JSON.stringify(store.db.query("SELECT * FROM config").all())).not.toContain(
      "fixture-password",
    );
    expect(store.get(prod, c.id).stored).toHaveLength(0);
    expect(() => store.save(prod, "feishu-work", {}, true, 0)).toThrow();
    expect(() => store.save(p, c.id, {}, false, 0)).toThrow();
    store.save(p, c.id, {}, false, 1, ["DB_URL"]);
    expect(values.size).toBe(0);
    expect(() => store.environment(p, c)).toThrow();
  } finally {
    store.db.close();
  }
});
test("全部服务真实握手，工作流的参数和读权限匹配当前工具", async () => {
  const db = new Store(":memory:");
  const runtime = new Runtime(db);
  try {
    for (let i = 0; i < services.length; i += 3)
      await Promise.all(
        services.slice(i, i + 3).map(async (service) => {
          const { tools } = await runtime.inspect(demo, service.id);
          expect(tools.length).toBeGreaterThan(0);
          for (const tool of tools.filter((t) => t.annotations?.readOnlyHint !== true)) {
            expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(
              expect.arrayContaining(["confirm", "previewId"]),
            );
          }
          for (const step of flows.flatMap((f) => f.steps).filter((s) => s.id === service.id)) {
            const t = tools.find((t) => t.name === step.tool);
            expect(t?.annotations?.readOnlyHint).toBe(true);
            for (const k of t?.inputSchema.required ?? [])
              expect(Object.hasOwn(step.args, k)).toBe(true);
            for (const k of Object.keys(step.args))
              expect(Object.hasOwn(t?.inputSchema.properties ?? {}, k)).toBe(true);
          }
        }),
      );
    const c = db.get(demo, "deskling-control");
    const write = await runtime.call(
      demo,
      c.id,
      "deskling_add_todo",
      { text: "example" },
      c.revision,
    );
    expect(write.isError).toBe(true);
  } finally {
    await runtime.sweep(true);
    db.db.close();
  }
}, 60000);
test("失败不中止独立步骤，重试跳过成功项，取消阻止后续执行", async () => {
  const steps = flows[0]?.steps ?? [];
  const c = new AbortController();
  let n = 0;
  const first = await execute(
    steps,
    async () => {
      if (++n === 1) throw Error();
      return { status: "success", summary: "", data: {} };
    },
    c.signal,
    () => {},
  );
  expect(n).toBe(steps.length);
  await execute(
    steps,
    async () => {
      n++;
      throw Error();
    },
    c.signal,
    () => {},
    first,
  );
  expect(n).toBe(steps.length + 1);
  c.abort();
  expect(
    await execute(
      steps,
      async () => {
        throw Error();
      },
      c.signal,
      () => {},
    ),
  ).toEqual({});
});

test("更换连接地址或身份需明确替换或删除旧凭据", () => {
  const keys = new Map<string, string>();
  const store = new Store(":memory:", {
    read: (k) => keys.get(k) ?? null,
    write: (k, v) => {
      keys.set(k, v);
    },
    delete: (k) => keys.delete(k),
  });
  try {
    const id = "zentao-v2";
    const target = { ZENTAO_BASE_URL: "https://one.invalid", ZENTAO_ACCOUNT: "a" };
    const c = store.save(demo, id, { ...target, ZENTAO_TOKEN: "first" }, false, 0);
    for (const change of [{ ZENTAO_BASE_URL: "https://two.invalid" }, { ZENTAO_ACCOUNT: "b" }])
      expect(() => store.save(demo, id, { ...target, ...change }, false, 1)).toThrow("重新提供");
    expect(store.environment(demo, c).ZENTAO_TOKEN).toBe("first");
    const next = store.save(
      demo,
      id,
      { ...target, ZENTAO_ACCOUNT: "b", ZENTAO_TOKEN: "second" },
      false,
      1,
    );
    expect(store.environment(demo, next).ZENTAO_TOKEN).toBe("second");
    expect([...keys.values()]).toEqual(["second"]);
    store.save(demo, id, target, false, 2, ["ZENTAO_TOKEN"]);
    expect(keys.size).toBe(0);
  } finally {
    store.db.close();
  }
});

test("发布核验分别比对记录和运行版本，缺失证据标为未核实", () => {
  const steps = flows.find((f) => f.name === "发布核验")?.steps ?? [];
  const ok = (data: object) => ({ status: "success", summary: "", data });
  const git = ok({ headId: "aaabbbccc" });
  const ci = ok({ record: { sha: "AAABBBCCC" }, running: { sha: "aaabbbc" } });
  expect(releaseCheck(steps, { 0: git, 1: ci })).toContain(
    "最近成功记录 一致 · 运行版本 提交号不同",
  );
  expect(releaseCheck(steps, { 0: git, 1: { ...ci, status: "failed" } })).toContain(
    "最近成功记录 未核实 · 运行版本 未核实",
  );
  const oldVersion = { sha: "bbbbbbb" };
  const prev = ok({ record: oldVersion, running: oldVersion, exactShaMatch: true });
  expect(reviewSteps(steps, { 0: git, 1: prev })[1]).toBe(true);
  expect(reviewSteps(steps, { 0: ok({ headId: oldVersion.sha }), 1: prev })[1]).toBe(false);
  expect(releaseCheck(steps, { 1: ci })).not.toContain("一致");
  expect(shouldRetry({ ...git, status: "unknown" })).toBe(true);
  expect(shouldRetry(git)).toBe(false);
});

test("关联待办草稿保留来源编号，不从失败结果生成待办", () => {
  const steps: Step[] = ["feishu_list_my_tasks", "zentao_get_bug", "mail_unanswered"].map(
    (tool) => ({ id: "test", tool, args: {} }),
  );
  const rows = linkedTasks(steps, {
    0: {
      status: "success",
      summary: "",
      data: { items: [{ taskGuid: "t1", summary: "核对", completedAt: "0" }] },
    },
    1: { status: "partial", summary: "", data: { id: 123, title: "状态异常", status: "active" } },
    2: { status: "failed", summary: "", data: { items: [{ id: "id", subject: "邮件" }] } },
  });
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    tool: "deskling_add_todo",
    args: { meta: { source: { kind: "feishu", id: "t1", status: "open" } } },
  });
  expect(rows[1]?.args.meta).toEqual({ source: { kind: "zentao", id: "123", status: "active" } });
  expect(rows[0]?.args.confirm).toBeUndefined();
});
