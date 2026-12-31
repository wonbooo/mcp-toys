import { releaseCheck, reviewSteps } from "./results";

type Params = Record<string, unknown>;
export type Step = { id: string; tool: string; args: Params };
function step(id: string, tool: string, args: Params = {}): Step {
  return { id, tool, args };
}
const git = step("git-delivery", "git_delivery_overview");
const history = step("git-delivery", "git_delivery_history", { limit: 10 });
const status = step("zentao-v2", "zentao_work_overview");
const issues = step("zentao-v2", "zentao_list_my_bugs", { status: "active" });
const events = step("feishu-work", "feishu_list_events");
const todos = step("deskling-control", "deskling_todos", { done: false });
const api = step("openapi-compare", "api_catalog");
const database = step("data-check", "db_select", {
  table: "orders",
  columns: ["id", "qty"],
  where: { id: "123" },
  orderBy: "id",
});
const redis = step("redis-inspect", "redis_read", { key: "demo:order:123" });
const compare = step("openapi-compare", "api_compare", {
  path: "/orders/{id}",
  values: { id: "123" },
  left: "test",
  right: "qa",
});
const impact = step("project-dependency", "dependency_impact", { file: "quantity.ts" });
const knowledge = step("repo-knowledge", "knowledge_search", { query: "订单" });
export const flows = [
  {
    name: "缺陷排查",
    steps: [
      step("zentao-v2", "zentao_get_bug", { id: 123 }),
      step("git-delivery", "git_delivery_issue", { ticket: "123", refs: ["main"] }),
      step("log-triage", "log_search", { files: ["api.jsonl"], keyword: "123" }),
      database,
      redis,
      compare,
    ],
  },
  {
    name: "发布核验",
    steps: [
      step("git-delivery", "git_delivery_compare", { base: "test", head: "main" }),
      step("ci-delivery", "ci_deployment", { alias: "test" }),
      compare,
      issues,
    ],
  },
  {
    name: "需求分析",
    steps: [
      step("feishu-work", "feishu_search_docs", { query: "订单" }),
      knowledge,
      step("document-compare", "document_compare", { before: "order-v1.md", after: "order-v2.md" }),
      impact,
    ],
  },
  {
    name: "数据对账",
    steps: [
      step("sheet-reconcile", "sheet_reconcile", {
        left: { file: "orders.csv" },
        right: { file: "shipments.csv" },
        keys: [
          { left: "订单号", right: "来源单号" },
          { left: "SKU", right: "商品编码" },
        ],
        fields: [
          { left: "应发数量", right: "实发数", mode: "decimal" },
          { left: "应收金额", right: "实收", mode: "decimal" },
        ],
        duplicates: "sum",
      }),
      database,
      redis,
    ],
  },
  {
    name: "晨间计划",
    steps: [
      events,
      step("feishu-work", "feishu_list_my_tasks"),
      status,
      step("mail-review", "mail_unanswered", { heuristic: true }),
      todos,
    ],
  },
  {
    name: "下班回顾",
    steps: [history, status, step("feishu-work", "feishu_list_my_tasks"), events, todos],
  },
  {
    name: "项目接手",
    steps: [
      git,
      step("repo-knowledge", "knowledge_list"),
      step("project-dependency", "dependency_modules"),
      step("local-dev-status", "dev_runtime"),
      step("local-dev-status", "dev_dependencies"),
    ],
  },
  { name: "回归范围", steps: [history, impact, api, issues] },
];
export type Outcome = { status: string; summary: string; data: unknown };
export function shouldRetry(out?: Outcome) {
  return !out || ["failed", "cancelled", "partial", "unknown"].includes(out.status);
}
export async function execute(
  steps: Step[],
  run: (step: Step) => Promise<Outcome>,
  signal: AbortSignal,
  notify: (i: number, value: Outcome) => void,
  prior: Record<number, Outcome> = {},
) {
  const result = { ...prior };
  for (const [i, step] of steps.entries()) {
    if (signal.aborted) break;
    if (!shouldRetry(result[i])) continue;
    notify(i, { status: "running", summary: "正在读取", data: null });
    let row: Outcome;
    try {
      row = await run(step);
    } catch {
      row = {
        status: signal.aborted ? "cancelled" : "failed",
        summary: signal.aborted ? "已取消" : "读取失败",
        data: null,
      };
    }
    result[i] = row;
    notify(i, row);
  }
  return result;
}
export function summarize(steps: Step[], results: Record<number, Outcome>) {
  const review = reviewSteps(steps, results);
  const lines = steps.map((s, i) => {
    const out = results[i];
    const status = out
      ? ((
          {
            success: "完成",
            partial: "不完整",
            failed: "失败",
            cancelled: "已取消",
            unknown: "结果未知",
          } as Record<string, string>
        )[out.status] ?? out.status)
      : "未运行";
    return [s.tool, review[i] && status === "完成" ? "需核对" : status, out?.summary]
      .filter(Boolean)
      .join(" · ");
  });
  return [...lines, releaseCheck(steps, results)].filter(Boolean).join("\n");
}
