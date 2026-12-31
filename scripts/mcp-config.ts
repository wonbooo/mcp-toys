import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

const server = (name: string, env: Record<string, string> = {}) => ({
  command: process.execPath,
  args: ["--no-env-file", "run", join(root, "servers", name, "src", "index.ts")],
  env,
});
export function localConfig() {
  return {
    mcpServers: {
      "git-delivery": server("git-delivery-mcp", {
        GIT_DELIVERY_REPOS: JSON.stringify({ "mcp-toys": root }),
      }),
      "sheet-reconcile": server("sheet-reconcile-mcp", {
        SHEET_RECONCILE_ROOT: join(root, "examples", "mcp-reconcile"),
      }),
      "log-triage": server("log-triage-mcp", {
        LOG_TRIAGE_ROOT: join(root, "examples", "mcp-triage"),
      }),
      "work-brief": server("feishu-zentao-brief-mcp"),
    },
  };
}
export function extendedConfig() {
  const demo = join(root, "examples", "mcp-extended");
  return {
    mcpServers: {
      "data-check": server("data-check-mcp", {
        DB_ALLOW: JSON.stringify({ orders: "id,sku,qty", shipments: "id,sku,qty" }),
      }),
      "openapi-compare": server("openapi-compare-mcp", {
        OPENAPI_ROOT: demo,
        OPENAPI_FILE: "openapi.yaml",
        API_GET_ALLOW: "[]",
      }),
      "ci-delivery": server("ci-delivery-mcp", {
        CI_JOBS: JSON.stringify({
          test: { provider: "gitlab", target: "demo/orders", environment: "test" },
          prod: { provider: "jenkins", target: "demo/deploy", environment: "prod" },
        }),
      }),
      "redis-inspect": server("redis-inspect-mcp", { REDIS_PREFIXES: "demo:order:" }),
      "repo-knowledge": server("repo-knowledge-mcp", { KNOWLEDGE_ROOT: demo }),
      "deskling-control": server("deskling-control-mcp", { DESKLING_ENABLE_WRITE: "0" }),
      "document-compare": server("document-compare-mcp", { DOCUMENT_ROOT: demo }),
      "mail-review": server("mail-review-mcp", {
        MAIL_SOURCE: "eml",
        MAIL_ROOT: demo,
        MAIL_SELF: "dev@example.invalid",
      }),
      "project-dependency": server("project-dependency-mcp", {
        DEPENDENCY_ROOT: join(demo, "code"),
      }),
      "local-dev-status": server("local-dev-status-mcp", { DEV_ROOT: root, DEV_SERVICES: "{}" }),
    },
  };
}
if (import.meta.main) {
  const extended = process.argv.includes("--extended");
  const body = `${JSON.stringify(extended ? extendedConfig() : localConfig(), null, 2)}\n`;
  if (process.argv.includes("--save")) {
    const output = join(root, "out", extended ? "mcp-extended.json" : "mcp-readonly.json");
    await mkdir(join(root, "out"), { recursive: true });
    try {
      await writeFile(output, body, { flag: "wx" });
      console.log(output);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      console.error("本地配置已存在，保留现有文件。去掉 --save 可输出当前模板。");
      process.exitCode = 1;
    }
  } else process.stdout.write(body);
}
