import type { Outcome, Step } from "./flows";

type Row = Record<string, unknown>;
const record = (x: unknown): Row => (x && typeof x === "object" ? (x as Row) : {});
const rows = (x: unknown) => (Array.isArray(x) ? x.map(record) : []);
export function evidence(tool: string, v: Row) {
  const list = rows(v.items);
  const more = v.hasMore || v.nextPage || v.nextPageToken ? "，还有下一页" : "";
  const count =
    typeof v.total === "number" ? `共 ${v.total} 项${more}` : `本页 ${list.length} 项${more}`;
  switch (tool) {
    case "sheet_reconcile":
      return `匹配 ${v.matched} 个键，差异 ${v.total} 项`;
    case "git_delivery_compare":
      return `分支相差 ${v.ahead} / ${v.behind} 个提交，变动 ${v.total} 个文件`;
    case "git_delivery_overview":
      return list
        .map((r) =>
          r.error
            ? "仓库访问失败"
            : `${r.repo} · ${r.branch} · ${String(r.commit).slice(0, 10)} · ${r.conflicts} 个冲突`,
        )
        .join("，");
    case "ci_deployment":
      return `${String(v.environment)} · ${v.exactShaMatch === null ? "运行版本未核实" : v.exactShaMatch ? "运行版本与记录一致" : "运行版本与记录不同"}`;
    case "api_compare":
      return `HTTP ${v.leftStatus} / ${v.rightStatus} · ${v.equal === true ? "可比内容一致" : v.equal === false ? `${list.length} 处差异` : "无法判定"}`;
    case "redis_read":
      return v.missing
        ? "键不存在"
        : `${v.type} · ${v.ttlMs === -1 ? "长期有效" : `剩余 ${v.ttlMs} ms`}`;
    case "zentao_work_overview": {
      const g = record(v.groupPages);
      return `逾期 ${record(g.overdue).total} · 今日 ${record(g.today).total} · 完成 ${record(v.completed).total ?? "未核实"}`;
    }
    case "zentao_get_bug":
      return `${String(v.title ?? v.id)} · ${String(v.status ?? "未核实")}`;
    case "dependency_modules":
      return `${String(record(v.scope).files)} 个文件 · ${record(v.scope).cacheHit ? "命中缓存" : "已分析"}`;
    case "dev_runtime":
      return `Bun ${String(v.bun)}`;
    case "dev_dependencies":
      return `未解析 ${v.notResolved} 项，版本不符 ${v.mismatched} 项`;
    default:
      return Array.isArray(v.items)
        ? count
        : String(v.summary ?? "已读取").replace(/^success(?: · )?/, "") || "已读取";
  }
}
export function requiresReview(tool: string, out: Outcome | undefined) {
  const v = record(out?.data);
  return (
    out?.status !== "success" ||
    v.exactShaMatch === false ||
    v.equal === false ||
    (tool === "api_compare" && (v.equal == null || v.bothSuccessful === false)) ||
    !!v.missing ||
    !!v.notResolved ||
    !!v.mismatched ||
    (tool === "ci_deployment" && v.exactShaMatch == null) ||
    (tool === "sheet_reconcile" && Number(v.total) > 0) ||
    rows(v.items).some((i) => !!i.conflicts)
  );
}
function releaseEvidence(steps: Step[], result: Record<number, Outcome>) {
  const data = (tool: string) => {
    const out = result[steps.findIndex((t) => t.tool === tool)];
    return out?.status === "success" || out?.status === "partial" ? record(out.data) : {};
  };
  const git = data("git_delivery_compare"),
    ci = data("ci_deployment");
  if (!steps.some((t) => t.tool === "ci_deployment")) return;
  const rev = String(git.headId ?? "");
  const label = (v: unknown) =>
    !rev || !v ? "未核实" : String(v).toLowerCase() === rev.toLowerCase() ? "一致" : "提交号不同";
  const deployment = label(record(ci.record).sha);
  const running = label(record(ci.running).sha);
  return {
    review: deployment !== "一致" || running !== "一致",
    summary: `与目标分支 HEAD 核对 · 最近成功记录 ${deployment} · 运行版本 ${running}`,
  };
}
export function releaseCheck(steps: Step[], result: Record<number, Outcome>) {
  return releaseEvidence(steps, result)?.summary ?? "";
}
export function reviewSteps(steps: Step[], result: Record<number, Outcome>) {
  const release = releaseEvidence(steps, result);
  return steps.map(
    (step, i) =>
      requiresReview(step.tool, result[i]) ||
      (step.tool === "ci_deployment" && release?.review === true),
  );
}
export function linkedTasks(steps: Step[], result: Record<number, Outcome>) {
  const tasks: Step[] = [];
  for (const [i, step] of steps.entries()) {
    const out = result[i];
    if (out?.status !== "success" && out?.status !== "partial") continue;
    const data = record(out.data);
    const source = (kind: string, id: unknown, title: unknown, status: unknown) => {
      if (!id || !title) return;
      tasks.push({
        id: "deskling-control",
        tool: "deskling_add_todo",
        args: {
          text: String(title).slice(0, 200),
          meta: { source: { kind, id: String(id), status: String(status ?? "").slice(0, 80) } },
        },
      });
    };
    if (step.tool === "zentao_get_bug") source("zentao", data.id, data.title, data.status);
    for (const item of rows(data.items).slice(0, 6)) {
      if (step.tool === "zentao_list_my_bugs") source("zentao", item.id, item.title, item.status);
      if (step.tool === "feishu_list_my_tasks")
        source(
          "feishu",
          item.guid ?? item.taskGuid,
          item.summary,
          item.completed || (item.completedAt && item.completedAt !== "0") ? "completed" : "open",
        );
      if (step.tool === "mail_unanswered") source("mail", item.id, item.subject, item.reason);
    }
  }
  return tasks;
}
