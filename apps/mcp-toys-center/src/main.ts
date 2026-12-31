import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { exportConfig, profile, service, services } from "./catalog";
import { Runtime } from "./runtime";
import { Store } from "./store";

const input = z.object({
  op: z.enum(["list", "create", "save", "inspect", "ping", "call", "export", "audit", "cancel"]),
  p: profile.optional(),
  id: z.string().optional(),
  tool: z.string().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  revision: z.int().optional(),
  write: z.boolean().default(false),
  values: z.record(z.string(), z.string().max(64000)).default({}),
  remove: z.array(z.string()).default([]),
  filter: z.string().optional(),
  job: z.uuid().optional(),
  readOnly: z.boolean().default(false),
});
export async function serve(store = new Store(), port = 0) {
  const runtime = new Runtime(store);
  const bundle = await Bun.build({
    entrypoints: [join(import.meta.dir, "ui.tsx")],
    minify: true,
    target: "browser",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  const js = await bundle.outputs[0]?.text();
  if (!js || !bundle.success) throw new Error("管理界面编译失败");
  const styles = await Bun.file(join(import.meta.dir, "style.css")).text();
  const token = randomBytes(32).toString("hex");
  const jobs = new Map<string, AbortController>();
  const timer = setInterval(() => void runtime.sweep(), 60000);
  timer.unref();
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  };
  function reply(data: unknown, status = 200) {
    return Response.json(data, { headers, status });
  }
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    maxRequestBodySize: 750000,
    idleTimeout: 90,
    async fetch(req) {
      const url = new URL(req.url);
      if (req.headers.get("host") !== server.url.host) return reply({}, 403);
      if (req.method === "GET") {
        const assets: Record<string, [string, string]> = {
          "/": [
            "text/html",
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MCP 工作台</title><link href="/style.css" rel="stylesheet"></head><body><div id="root"></div><script src="/app.js" defer></script></body></html>',
          ],
          "/app.js": ["text/javascript", js],
          "/style.css": ["text/css", styles],
        };
        const asset = assets[url.pathname];
        return asset
          ? new Response(asset[1], {
              headers: { ...headers, "Content-Type": `${asset[0]};charset=utf-8` },
            })
          : reply({}, 404);
      }
      if (
        req.method !== "POST" ||
        url.pathname !== "/api" ||
        req.headers.get("origin") !== server.url.origin ||
        req.headers.get("authorization") !== `Bearer ${token}` ||
        req.headers.get("content-type") !== "application/json"
      )
        return reply({}, 403);
      try {
        const a = input.parse(await req.json());
        if (a.op === "cancel" && a.job) {
          jobs.get(a.job)?.abort();
          return reply({});
        }
        const p = a.p ?? store.profiles()[0];
        if (!p) return reply({}, 400);
        const configs = services.map((s) => store.get(p, s.id));
        if (a.op === "list") return reply({ services, configs, profiles: store.profiles(), p });
        if (a.op === "create") {
          store.create(p);
          return reply({});
        }
        if (a.op === "export")
          return reply(
            exportConfig(
              p,
              configs.filter((c) => c.revision && (!a.id || a.id === c.id)),
            ),
          );
        if (a.op === "audit") return reply(store.audit(p, a.filter ?? ""));
        const id = service(a.id ?? "").id;
        if (a.op === "save") {
          const c = store.save(p, id, a.values, a.write, a.revision ?? 0, a.remove);
          await runtime.drop(p, id);
          return reply(c);
        }
        if (a.op === "inspect" || a.op === "ping")
          return reply(await runtime.inspect(p, id, a.op === "ping"));
        if (a.op !== "call" || !a.tool || !a.job || jobs.has(a.job) || jobs.size >= 24)
          return reply({}, 400);
        const controller = new AbortController();
        jobs.set(a.job, controller);
        try {
          return reply(
            await runtime.call(
              p,
              id,
              a.tool,
              a.args ?? {},
              a.revision ?? 0,
              AbortSignal.any([controller.signal, req.signal]),
              a.readOnly,
            ),
          );
        } finally {
          jobs.delete(a.job);
        }
      } catch {
        return reply(
          {
            message:
              "请检查配置、版本和系统凭据库。更改连接地址或身份时请重新填写凭据，生产环境仅支持读取。",
          },
          400,
        );
      }
    },
  });
  return {
    server,
    token,
    close: async () => {
      clearInterval(timer);
      for (const c of jobs.values()) c.abort();
      server.stop(true);
      await runtime.sweep(true);
      store.db.close();
    },
  };
}
if (import.meta.main) {
  const app = await serve();
  console.log("本机工作台链接仅本次启动有效，请勿分享");
  console.log(`${app.server.url.origin}/#${app.token}`);
  process.once("SIGINT", () => void app.close());
}
