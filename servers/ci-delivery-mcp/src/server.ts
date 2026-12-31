import { configured, endpoint, http, required, safe, server, short, tool } from "mcp-toys-kit";
import { InputError } from "mcp-toys-operations";
import { z } from "zod";
import { logTail } from "./tail";

const job = z.object({
  provider: z.enum(["jenkins", "gitlab"]),
  target: z.string().min(1).max(320),
  environment: z.string().min(1).max(120),
});
function jobs() {
  const parsed = z.record(short, job).safeParse(JSON.parse(required("CI_JOBS")));
  if (!parsed.success) throw new InputError("请检查 CI_JOBS。");
  return parsed.data;
}

type Build = {
  id: number;
  name?: string;
  status?: string;
  commit?: { id?: string };
  ref?: string;
  sha?: string;
  finished_at?: string;
  created_at?: string;
  web_url?: string;
  number?: number;
  result?: string;
  timestamp?: number;
  url?: string;
  actions?: { lastBuiltRevision?: { SHA1?: string } }[];
};
function summary(x: Build) {
  const revisions = [
    ...new Set(
      x.actions?.flatMap((a) => (a?.lastBuiltRevision?.SHA1 ? [a.lastBuiltRevision.SHA1] : [])) ??
        [],
    ),
  ];
  return {
    id: x.number ?? x.id,
    name: x.name,
    status: x.result ?? x.status,
    ref: x.ref,
    sha: x.sha ?? x.commit?.id ?? (revisions.length === 1 ? revisions[0] : undefined),
    revisions: revisions.length > 1 ? revisions : undefined,
    time:
      x.finished_at ??
      x.created_at ??
      (x.timestamp ? new Date(x.timestamp).toISOString() : undefined),
    url: x.web_url ?? x.url,
  };
}
function client(alias: string) {
  const sources = jobs();
  const source = Object.hasOwn(sources, alias) ? sources[alias] : undefined;
  if (!source) throw new InputError("构建任务别名未配置。");
  const gitlab = source.provider === "gitlab";
  const base = required(gitlab ? "GITLAB_URL" : "JENKINS_URL");
  const headers: Record<string, string> = {};
  if (gitlab && process.env.GITLAB_TOKEN) headers["PRIVATE-TOKEN"] = required("GITLAB_TOKEN");
  if (!gitlab && process.env.JENKINS_TOKEN)
    headers.Authorization = `Basic ${Buffer.from(`${required("JENKINS_USER")}:${required("JENKINS_TOKEN")}`).toString("base64")}`;
  const parts = source.target.split("/");
  if (parts.some((p) => !p || p === ".." || p === ".")) throw new InputError("任务路径无效。");
  const prefix = gitlab
    ? `/api/v4/projects/${encodeURIComponent(source.target)}`
    : `/job/${parts.map((p) => encodeURIComponent(p)).join("/job/")}`;
  const get = async (path: string, params: Record<string, string> = {}) => {
    const url = endpoint(base, prefix + path);
    url.search = new URLSearchParams(params).toString();
    const res = await http(url, { headers }, 2_000_000);
    if (!res.ok) throw new InputError(`CI 读取失败，HTTP ${res.status}。`);
    return res.body;
  };
  return {
    source,
    get,
    gitlab,
    tail: (path: string, count: number) => logTail(endpoint(base, prefix + path), headers, count),
  };
}
async function running(alias: string) {
  if (!process.env.CI_VERSION_URLS) return;
  const urls = configured("CI_VERSION_URLS");
  if (!Object.hasOwn(urls, alias)) return;
  const url = new URL(urls[alias] ?? "");
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new InputError("版本地址无效。");
  const res = await http(url, {}, 65536);
  if (!res.ok) throw new InputError("读取应用版本失败。");
  const info = JSON.parse(res.body);
  return z
    .object({ sha: z.string().regex(/^[a-f0-9]{7,64}$/i), version: z.string().max(128).optional() })
    .parse(info);
}
const tree = "number,result,timestamp,url,actions[lastBuiltRevision[SHA1]]";
export async function deployment(alias: string) {
  const { gitlab, source, get } = client(alias);
  let latest: Build | undefined;
  if (gitlab) {
    const entries = JSON.parse(
      await get("/deployments", {
        environment: source.environment,
        status: "success",
        order_by: "finished_at",
        sort: "desc",
        per_page: "1",
      }),
    );
    if (!Array.isArray(entries)) throw new InputError("GitLab 部署记录格式异常。");
    latest = entries[0];
  } else {
    const body = JSON.parse(await get("/api/json", { tree: `lastSuccessfulBuild[${tree}]` }));
    latest = body.lastSuccessfulBuild;
  }
  let live: Awaited<ReturnType<typeof running>>,
    partial = false;
  try {
    live = await running(alias);
  } catch {
    partial = true;
  }
  const record = latest ? summary(latest) : null;
  const same = live && record?.sha ? live.sha.toLowerCase() === record.sha.toLowerCase() : null;
  return {
    alias,
    environment: source.environment,
    evidence: gitlab ? "successfulDeployment" : "successfulJob",
    record,
    running: live ?? null,
    exactShaMatch: same,
    partial,
  };
}
export function createServer() {
  const mcp = server("ci-delivery-mcp");
  tool(mcp, "ci_targets", "列出授权的 CI 任务别名和环境。", {}, () => ({
    items: Object.entries(jobs()).map(([alias, j]) => ({
      alias,
      provider: j.provider,
      environment: j.environment,
    })),
  }));
  tool(
    mcp,
    "ci_builds",
    "读取 GitLab Job 或 Jenkins 构建历史和提交。",
    { alias: short, limit: z.int().min(1).max(50).default(10) },
    async (a) => {
      const { get, gitlab } = client(a.alias);
      const rows: Build[] = gitlab
        ? JSON.parse(await get("/jobs", { per_page: String(a.limit) }))
        : JSON.parse(await get("/api/json", { tree: `builds[${tree}]{0,${a.limit}}` })).builds;
      return safe({ items: rows.slice(0, a.limit).map(summary) });
    },
    "remote",
  );
  tool(
    mcp,
    "ci_log",
    "读取构建日志末尾并标记常见失败行。",
    { alias: short, id: z.int().positive(), lines: z.int().min(1).max(150).default(40) },
    async (a) => {
      const { tail, gitlab } = client(a.alias);
      return tail(gitlab ? `/jobs/${a.id}/trace` : `/${a.id}/consoleText`, a.lines);
    },
    "remote",
  );
  tool(
    mcp,
    "ci_deployment",
    "核对环境最近部署记录与可选版本端点。Jenkins 返回最近成功任务。",
    { alias: short },
    async (a) => safe(await deployment(a.alias)),
    "remote",
  );
  tool(
    mcp,
    "ci_compare",
    "按两个环境分别核对发布提交和运行版本。",
    { left: short, right: short },
    async (a) => {
      const [left, right] = await Promise.all([deployment(a.left), deployment(a.right)]);
      return safe({
        left,
        right,
        partial: left.partial || right.partial,
        recordsEqual:
          left.record?.sha && right.record?.sha ? left.record.sha === right.record.sha : null,
        runningEqual: left.running && right.running ? left.running.sha === right.running.sha : null,
      });
    },
    "remote",
  );
  return mcp;
}
