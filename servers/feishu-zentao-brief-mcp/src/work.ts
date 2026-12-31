import { FeishuClient, loadClientConfig as feishuConfig } from "feishu-client";
import { InputError } from "mcp-toys-operations";
import {
  validDate,
  ZentaoClient,
  ZentaoDomain,
  loadClientConfig as zentaoConfig,
} from "zentao-client";
import { type CalendarOptions, calendar, dayIn, localDate, validateHours } from "./calendar.ts";

export type Source = "feishu_tasks" | "feishu_calendar" | "zentao_tasks" | "zentao_bugs";
type Config = {
  feishu?: FeishuClient;
  zentao?: ZentaoDomain;
  feishuIssue?: string;
  zentaoIssue?: string;
};
export function clients(env: Record<string, string | undefined> = process.env) {
  const cfg: Config = {};
  try {
    const settings = feishuConfig(env);
    if (settings.tokenMode === "tenant") throw new Error();
    cfg.feishu = new FeishuClient({ ...settings, tokenMode: "user" });
  } catch {
    cfg.feishuIssue = "请配置飞书用户登录或 FEISHU_USER_TOKEN。";
  }
  try {
    const settings = zentaoConfig(env);
    if (!settings.token && !(settings.account && settings.password)) throw new Error();
    cfg.zentao = new ZentaoDomain(new ZentaoClient(settings));
  } catch {
    cfg.zentaoIssue = "请检查 ZENTAO_BASE_URL 及登录配置。";
  }
  return cfg;
}
export function describe(cfg: Config) {
  return {
    feishu: { configured: !!cfg.feishu, issue: cfg.feishuIssue },
    zentao: { configured: !!cfg.zentao, hasAccount: !!cfg.zentao?.account, issue: cfg.zentaoIssue },
    notice: "仅检查本地配置，不探测权限或显示令牌。禅道个人归属使用配置账号。",
  };
}
function required<T>(v: T | undefined, problem?: string) {
  if (!v) throw new InputError(problem ?? "来源未配置。");
  return v;
}
function problem(e: unknown) {
  if (e instanceof InputError) return e.message;
  const err = e as { status?: number; kind?: string };
  if (err?.status === 401 || err?.kind === "auth") return "登录已失效，请重新授权。";
  if (err?.status === 403) return "没有访问权限。";
  return "读取失败，请检查登录状态、权限和网络。";
}
type Item = {
  source: Source;
  id: string;
  title: string;
  day?: string;
  priority?: number;
  severity?: number;
  url?: string;
  status?: string;
};
type Outcome = {
  items: Item[];
  partial: boolean;
  scanned: number;
  issues?: unknown[];
  skippedSources?: number;
  invalid?: number;
  nextPage?: number;
};
type Range = { start: string; end: string };
function title(v?: string) {
  return (v ?? "").replace(/\s+/g, " ").slice(0, 200);
}
function link(v?: string) {
  if (!v) return undefined;
  try {
    const url = new URL(v);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search)
      return;
    return v.slice(0, 640);
  } catch {
    return;
  }
}
async function tasks(
  cfg: Config,
  source: Source,
  zone: string,
  maxSources: number,
  range?: Range,
): Promise<Outcome> {
  if (source === "feishu_tasks") {
    const client = required(cfg.feishu, cfg.feishuIssue);
    let token: string | undefined,
      scanned = 0,
      invalid = 0;
    const seen = new Set<string>();
    const items: Item[] = [];
    const cursors = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const result = await client.task.listMyTasks({
        completed: !!range,
        limit: 200,
        pageToken: token,
      });
      for (const t of result.items) {
        scanned++;
        if (!t.taskGuid) {
          invalid++;
          continue;
        }
        if (seen.has(t.taskGuid)) continue;
        seen.add(t.taskGuid);
        const day = localDate(range ? t.completedAt : t.due, zone);
        if (range) {
          if (!day || !t.completed) {
            invalid++;
            continue;
          }
          if (day < range.start || day > range.end) continue;
        } else {
          if (t.completed) continue;
          if (t.due && !day) invalid++;
        }
        items.push({
          source,
          id: t.taskGuid,
          title: title(t.summary),
          day,
          url: link(t.url),
          status: t.status,
        });
      }
      if (!result.truncated) return { items, scanned, invalid, partial: invalid > 0 };
      token = result.nextPageToken;
      if (!token || cursors.has(token)) break;
      cursors.add(token);
    }
    return { items, scanned, invalid, partial: true };
  }
  const domain = required(cfg.zentao, cfg.zentaoIssue);
  if ((source === "zentao_bugs" || range) && !domain.account)
    throw new InputError("此查询需要 ZENTAO_ACCOUNT。");
  const opts = { maxSources, limit: 200 };
  const raw =
    source === "zentao_bugs"
      ? await domain.listMyBugs({ ...opts, status: "active", scope: "assigned" })
      : await domain.listMyTasks({
          ...opts,
          view: range ? "completed" : "actionable",
          finishedFrom: range?.start,
          finishedTo: range?.end,
        });
  const items: Item[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  for (const t of raw.items) {
    if (!t.id) {
      invalid++;
      continue;
    }
    const id = String(t.id);
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({
      source,
      id,
      title: title(t.title),
      day: validDate(range && "finishedDate" in t ? t.finishedDate : t.deadline),
      priority: t.pri,
      severity: "severity" in t ? t.severity : undefined,
      url: link(t.url),
      status: t.status,
    });
  }
  return {
    items,
    scanned: raw.scannedRecords,
    partial: raw.truncated || invalid > 0,
    issues: raw.issues,
    skippedSources: raw.skippedSources,
    invalid,
    nextPage: raw.nextPage,
  };
}

async function collect(
  cfg: Config,
  sources: Source[],
  zone: string,
  maxSources: number,
  range?: Range,
) {
  const items: Item[] = [];
  const coverage = [];
  for (const source of new Set(sources)) {
    if (source === "feishu_calendar") continue;
    try {
      const { items: rows, ...scope } = await tasks(cfg, source, zone, maxSources, range);
      items.push(...rows);
      coverage.push({ source, returned: rows.length, ...scope });
    } catch (e) {
      coverage.push({ source, partial: true, error: problem(e) });
    }
  }
  items.sort(
    (a, b) =>
      (a.day ?? "9999-99-99").localeCompare(b.day ?? "9999-99-99") ||
      (a.priority || 99) - (b.priority || 99) ||
      a.id.localeCompare(b.id),
  );
  return { items, coverage };
}
export async function focus(cfg: Config, opts: CalendarOptions) {
  validateHours(opts);
  try {
    return await calendar(required(cfg.feishu, cfg.feishuIssue), opts);
  } catch (e) {
    throw new InputError(problem(e));
  }
}
type Options = { sources: Source[]; maxSources: number; timezone: string; limit: number };
export async function daily(cfg: Config, options: Options & CalendarOptions) {
  const date = dayIn(options.timezone, options.date).toString();
  const a = { ...options, date };
  const wantCalendar = a.sources.includes("feishu_calendar");
  if (wantCalendar) validateHours(a);
  const [data, agenda] = await Promise.all([
    collect(cfg, a.sources, a.timezone, a.maxSources),
    wantCalendar
      ? focus(cfg, a).catch((e) => ({ error: problem(e), partial: true, focusSlots: null }))
      : undefined,
  ]);
  const { items, coverage } = data;
  const overdue = items.filter((t) => t.day && t.day < date);
  const due = items.filter((t) => t.day === date);
  const future = items.filter((t) => t.day && t.day > date);
  const unscheduled = items.filter((t) => !t.day);
  const group = (entries: Item[]) => ({
    count: entries.length,
    items: entries.slice(0, a.limit),
    omitted: Math.max(entries.length - a.limit, 0),
  });
  return {
    date,
    timezone: a.timezone,
    agenda,
    coverage,
    partial: !!agenda?.partial || coverage.some((c) => c.partial),
    groups: {
      overdue: group(overdue),
      today: group(due),
      upcoming: group(future),
      unscheduled: group(unscheduled),
    },
    notice:
      "日程按所选日期读取。事项为当前状态，分组日期只用来判断期限。覆盖不全时计数仅代表已读范围。",
  };
}

export async function report(cfg: Config, a: Options & Range) {
  const from = dayIn(a.timezone, a.start),
    to = dayIn(a.timezone, a.end);
  const days = from.until(to).days;
  if (days < 0 || days > 30) throw new InputError("报告时间范围须为 1 到 31 天，含首尾日期。");
  const { items, coverage } = await collect(cfg, a.sources, a.timezone, a.maxSources, a);
  const partial = coverage.some((c) => c.partial);
  const rows = items.slice(0, a.limit);
  const markdown = [
    `## 完成事项 · ${a.start} 至 ${a.end}`,
    partial ? "部分来源未查全，请核对覆盖范围。" : "",
    ...rows.map(
      (item) =>
        `- ${item.day} · ${item.source === "feishu_tasks" ? "飞书任务 " : "禅道任务 #"}${item.id} ${item.title.replace(/[\\[\]<>*_\x60]/g, "\\$&")}`,
    ),
    items.length > a.limit ? `另有 ${items.length - a.limit} 条，已省略。` : "",
    !rows.length ? "当前已读范围内没有符合条件的完成记录。" : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    start: a.start,
    end: a.end,
    timezone: a.timezone,
    coverage,
    partial,
    total: items.length,
    items: rows,
    omitted: items.length - rows.length,
    markdown,
    basis:
      "飞书为我负责任务的已完成记录，无法据此证明由本人完成。禅道按配置账号 finishedBy 和实例完成日期统计。只生成草稿。",
  };
}
