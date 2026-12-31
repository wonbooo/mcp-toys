import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extendedConfig } from "./mcp-config";
import { session } from "./mcp-session";

const servers = extendedConfig().mcpServers;
const root = join(import.meta.dir, "..");
const writers = [
  "deskling_add_todo",
  "deskling_complete_todo",
  "deskling_sync_todo",
  "deskling_progress",
  "deskling_notify",
];
test("独立 stdio · 表授权、桌宠预览、知识库、文档对比、依赖和本地运行环境", async () => {
  expect(Object.keys(servers)).toHaveLength(10);
  await session(
    "data-check-mcp",
    root,
    4,
    async (call) => {
      expect(await call("db_tables")).toMatchObject({
        items: [{ table: "orders" }, { table: "shipments" }],
      });
    },
    servers["data-check"].env,
  );
  await session(
    "deskling-control-mcp",
    root,
    8,
    async (call) => {
      expect(await call("deskling_add_todo", { text: "demo" })).toMatchObject({
        dryRun: true,
        enabled: false,
        operationStatus: "preview",
      });
      expect(await call("deskling_progress", { percent: 60, text: "审计" })).toMatchObject({
        payload: { text: "60% · 审计" },
      });
    },
    servers["deskling-control"].env,
    writers,
  );
  await session(
    "repo-knowledge-mcp",
    root,
    3,
    async (call) => {
      expect(await call("knowledge_search", { query: "自动提交" })).toMatchObject({
        items: [{ file: "order-v2.md", line: 3 }],
      });
      expect(
        await call("knowledge_read", { file: "order-v1.md", from: 3, count: 1 }),
      ).toMatchObject({ items: [{ line: 3 }] });
    },
    servers["repo-knowledge"].env,
  );
  await session(
    "document-compare-mcp",
    root,
    3,
    async (call) => {
      expect(
        await call("document_compare", { before: "order-v1.md", after: "order-v2.md" }),
      ).toMatchObject({
        added: 1,
        removed: 1,
        equal: false,
        items: [
          { kind: "removed", line: 3 },
          { kind: "added", line: 3 },
        ],
      });
    },
    servers["document-compare"].env,
  );
  await session(
    "project-dependency-mcp",
    root,
    4,
    async (call) => {
      expect(await call("dependency_impact", { file: "quantity.ts" })).toMatchObject({
        items: [{ file: "order.ts", distance: 1 }],
      });
      expect(await call("dependency_cycles")).toMatchObject({ total: 0 });
    },
    servers["project-dependency"].env,
  );
  const service = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("ok") });
  try {
    await session(
      "local-dev-status-mcp",
      root,
      4,
      async (call) => {
        expect(await call("dev_runtime")).toMatchObject({ bun: Bun.version });
        expect(await call("dev_services")).toMatchObject({
          items: [{ name: "test", listening: true, healthy: true }],
        });
        expect(await call("dev_ports")).toMatchObject({
          items: [{ port: service.port, listening: true }],
        });
        expect(await call("dev_dependencies")).toMatchObject({ notResolved: 0, mismatched: 0 });
      },
      {
        ...servers["local-dev-status"].env,
        DEV_SERVICES: JSON.stringify({ test: service.url.href }),
      },
    );
  } finally {
    service.stop(true);
  }
}, 60000);

test("独立 stdio · EML 回复关系、待办候选与只生成草稿", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mcp-mail-"));
  try {
    const src = await Bun.file(join(root, "examples/mcp-extended/review.eml")).text();
    await Bun.write(join(dir, "a.eml"), src);
    await Bun.write(join(dir, "b.eml"), src.replace("review-42", "review-43"));
    await Bun.write(
      join(dir, "sent.eml"),
      "From: dev@example.invalid\nTo: qa@example.invalid\nSubject: Re: Order demo\nIn-Reply-To: <review-42@example.invalid>\n\nDone.",
    );
    await session(
      "mail-review-mcp",
      root,
      5,
      async (call) => {
        expect(await call("mail_search", { query: "order demo" })).toMatchObject({ total: 3 });
        const result = await call("mail_unanswered");
        expect(result).toMatchObject({ sentScanned: 1, total: 1 });
        const id = (result.items as { id: string }[])[0]?.id;
        expect(await call("mail_read", { id })).toMatchObject({ from: "qa@example.invalid" });
        expect(await call("mail_actions")).toMatchObject({ total: 2 });
        expect(await call("mail_draft", { id })).toMatchObject({
          to: "qa@example.invalid",
          subject: "Re: Order demo",
          draftOnly: true,
        });
      },
      { ...servers["mail-review"].env, MAIL_ROOT: dir },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 20000);

test("独立 stdio · 对照两个 OpenAPI 环境、GitLab Jobs 与部署、Jenkins 构建和实际版本", async () => {
  const sha = "deadbeef";
  const called: string[] = [];
  const service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url),
        path = url.pathname;
      called.push(`${req.method} ${path}`);
      if (path.endsWith("/orders/123") && url.searchParams.get("detail") === "yes")
        return Response.json({ qty: path.startsWith("/a/") ? 1 : 2, token: "secret-value" });
      if (path === "/api/v4/projects/demo%2Forders/jobs")
        return Response.json([{ id: 99, status: "failed", commit: { id: sha } }]);
      if (path.endsWith("/jobs/99/trace")) return new Response("error password=secret-value");
      if (
        path.endsWith("/deployments") &&
        url.searchParams.get("environment") === "test" &&
        url.searchParams.get("status") === "success"
      )
        return Response.json([{ id: 2, sha }]);
      if (path === "/job/demo/job/deploy/api/json") {
        const build = {
          number: 7,
          result: "SUCCESS",
          actions: [{ lastBuiltRevision: { SHA1: sha } }],
        };
        return Response.json({ builds: [build], lastSuccessfulBuild: build });
      }
      if (path === "/test") return Response.json({ sha });
      if (path === "/prod") return Response.json({ sha: "12345678" });
      return new Response(null, { status: 404 });
    },
  });
  const base = service.url.origin;
  try {
    await session(
      "openapi-compare-mcp",
      root,
      3,
      async (call) => {
        expect(await call("api_catalog", { query: "订单" })).toMatchObject({ total: 2 });
        expect(await call("api_template", { path: "/orders", method: "POST" })).toMatchObject({
          body: { sku: "A001", qty: 1 },
        });
        const out = await call("api_compare", {
          path: "/orders/{id}",
          values: { id: "123", detail: "yes" },
          left: "test",
          right: "qa",
        });
        expect(out).toMatchObject({
          leftStatus: 200,
          rightStatus: 200,
          items: [{ path: "/body/qty", before: 1, after: 2 }],
        });
        expect(JSON.stringify(out)).not.toContain("secret-value");
      },
      {
        ...servers["openapi-compare"].env,
        API_BASES: JSON.stringify({ test: `${base}/a`, qa: `${base}/b` }),
        API_GET_ALLOW: '["/orders/{id}"]',
      },
    );
    await session(
      "ci-delivery-mcp",
      root,
      5,
      async (call) => {
        expect(await call("ci_builds", { alias: "test" })).toMatchObject({
          items: [{ id: 99, sha }],
        });
        expect(await call("ci_builds", { alias: "prod" })).toMatchObject({
          items: [{ id: 7, sha }],
        });
        const log = await call("ci_log", { alias: "test", id: 99 });
        expect(JSON.stringify(log)).not.toContain("secret-value");
        expect(log).toMatchObject({ items: [{ failure: true }] });
        expect(await call("ci_compare", { left: "test", right: "prod" })).toMatchObject({
          left: { exactShaMatch: true },
          right: { exactShaMatch: false },
          recordsEqual: true,
          runningEqual: false,
        });
      },
      {
        ...servers["ci-delivery"].env,
        GITLAB_URL: base,
        JENKINS_URL: base,
        CI_VERSION_URLS: JSON.stringify({ test: `${base}/test`, prod: `${base}/prod` }),
      },
    );
    expect(called.every((c) => c.startsWith("GET "))).toBe(true);
  } finally {
    service.stop(true);
  }
}, 30000);

test("独立 stdio · 通过本地 RESP 模拟服务验证 Bun Redis 客户端和只读指令", async () => {
  const commands: string[] = [];
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      data(socket, data) {
        for (const line of data
          .toString()
          .split(/\*\d+\r\n/)
          .filter(Boolean)) {
          const cmd = line.split("\r\n")[1]?.toUpperCase() ?? "";
          commands.push(cmd);
          const value = line.includes("order:b") ? '{"n":2}' : '{"n":1}';
          socket.write(
            cmd === "TYPE"
              ? "+string\r\n"
              : cmd === "PTTL"
                ? ":3000\r\n"
                : cmd === "STRLEN"
                  ? ":7\r\n"
                  : cmd === "GETRANGE"
                    ? `$7\r\n${value}\r\n`
                    : "+OK\r\n",
          );
        }
      },
    },
  });
  try {
    await session(
      "redis-inspect-mcp",
      root,
      4,
      async (call) => {
        expect(await call("redis_scope")).toMatchObject({ prefixes: ["demo:order:"] });
        expect(await call("redis_meta", { key: "demo:order:a" })).toMatchObject({
          type: "string",
          ttlMs: 3000,
        });
        expect(await call("redis_read", { key: "demo:order:a" })).toMatchObject({ data: { n: 1 } });
        expect(
          await call("redis_compare", { key: "demo:order:a", other: "demo:order:b" }),
        ).toMatchObject({ equal: false, items: [{ path: "/data/n", before: 1, after: 2 }] });
      },
      { ...servers["redis-inspect"].env, REDIS_URL: `redis://127.0.0.1:${listener.port}` },
    );
    expect(
      commands.every((c) => ["TYPE", "PTTL", "STRLEN", "GETRANGE", "CLIENT", "HELLO"].includes(c)),
    ).toBe(true);
  } finally {
    listener.stop(true);
  }
}, 20000);
