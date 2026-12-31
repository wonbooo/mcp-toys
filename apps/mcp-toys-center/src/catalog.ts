import { join, resolve } from "node:path";
import { z } from "zod";
import { extendedConfig, localConfig } from "../../../scripts/mcp-config";
export const root = resolve(import.meta.dir, "../../..");
const feishu =
  "FEISHU_APP_ID FEISHU_APP_SECRET FEISHU_USER_TOKEN FEISHU_BASE_URL FEISHU_WEB_URL FEISHU_TOKEN_MODE FEISHU_DOWNLOAD_ROOT";
const zentao = "ZENTAO_BASE_URL ZENTAO_WEB_URL ZENTAO_ACCOUNT ZENTAO_TOKEN ZENTAO_PASSWORD";
const definitions = [
  ["git-delivery", "Git 交付", "GIT_DELIVERY_REPOS GIT_DELIVERY_ROOT", "git_delivery_overview"],
  ["sheet-reconcile", "表格核对", "SHEET_RECONCILE_ROOT", "sheet_list_files"],
  ["log-triage", "日志排查", "LOG_TRIAGE_ROOT", "log_list"],
  ["work-brief", "工作简报", `${feishu} ${zentao}`, "work_sources"],
  ["data-check", "数据库", "DB_URL DB_ALLOW DB_SCHEMA", "db_tables"],
  [
    "openapi-compare",
    "接口对比",
    "OPENAPI_ROOT OPENAPI_FILE API_BASES API_TOKENS API_GET_ALLOW",
    "api_catalog",
  ],
  [
    "ci-delivery",
    "构建与发布",
    "CI_JOBS CI_VERSION_URLS GITLAB_URL GITLAB_TOKEN JENKINS_URL JENKINS_USER JENKINS_TOKEN",
    "ci_targets",
  ],
  ["redis-inspect", "Redis", "REDIS_URL REDIS_PREFIXES", "redis_scope"],
  ["repo-knowledge", "知识库", "KNOWLEDGE_ROOT", "knowledge_list"],
  ["deskling-control", "桌宠", "DESKLING_CONTROL_TOKEN", "deskling_status"],
  ["document-compare", "文档对比", "DOCUMENT_ROOT", "document_list"],
  [
    "mail-review",
    "邮件",
    "MAIL_SOURCE MAIL_ROOT MAIL_SELF MAIL_IMAP_HOST MAIL_IMAP_USER MAIL_IMAP_PASSWORD MAIL_INBOX MAIL_SENT_FOLDER",
    "mail_search",
  ],
  ["project-dependency", "依赖分析", "DEPENDENCY_ROOT", "dependency_modules"],
  ["local-dev-status", "开发环境", "DEV_ROOT DEV_SERVICES", "dev_runtime"],
  ["feishu-work", "飞书", feishu, "feishu_whoami"],
  [
    "zentao-v2",
    "禅道",
    `${zentao} ZENTAO_EXTENDED_BUG_ASSIGN ZENTAO_EXTENDED_TASK_PROGRESS`,
    "zentao_whoami",
  ],
] as const;
export const secret = (k: string) =>
  /^(?:DB_URL|REDIS_URL|API_TOKENS|.*_(?:TOKEN|PASSWORD|SECRET))$/.test(k);
export const services = definitions.map(([id, label, keys, probe]) => ({
  id,
  label,
  probe,
  keys: [...keys.split(" "), "MCP_REDACT_FIELDS"].map((name) => ({ name, private: secret(name) })),
  directory: `${id === "work-brief" ? "feishu-zentao-brief" : id}-mcp`,
  write: ["feishu-work", "zentao-v2", "deskling-control"].includes(id),
}));
export function service(id: string) {
  const item = services.find((s) => s.id === id);
  if (!item) throw new Error("服务不存在");
  return item;
}
export const bounded = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[\p{L}\p{N} _.-]+$/u);
export const profile = z.object({
  project: bounded,
  environment: z.enum(["dev", "test", "uat", "prod"]),
  name: bounded,
});
export type Profile = z.infer<typeof profile>;
export const demo: Profile = { project: "本地示例", environment: "dev", name: "内置数据" };
export type Config = {
  id: string;
  write: boolean;
  values: Record<string, string>;
  stored: string[];
  revision: number;
};
export function initial() {
  const all = { ...localConfig().mcpServers, ...extendedConfig().mcpServers };
  return Object.entries(all).map(([id, v]) => ({
    id,
    values: Object.fromEntries(Object.entries(v.env).filter(([k]) => !k.endsWith("ENABLE_WRITE"))),
  }));
}
export function exportConfig(p: Profile, rows: Config[]) {
  return {
    mcpServers: Object.fromEntries(
      rows.map((r) => [
        r.id,
        {
          command: process.execPath,
          args: [
            "--no-env-file",
            "run",
            join(import.meta.dir, "gateway.ts"),
            JSON.stringify(p),
            r.id,
            String(r.revision),
          ],
        },
      ]),
    ),
  };
}
