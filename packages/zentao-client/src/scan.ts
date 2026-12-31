import { summarizeTask } from "./normalize.ts";
import { asNumber, asString, type Raw } from "./util.ts";
export interface Scan {
  page?: number;
  refresh?: boolean;
  maxSources?: number;
  keyword?: string;
  priority?: number;
  status?: string;
}

export function isClosedTask(raw: Raw): boolean {
  const status = asString(raw.status);
  return status === "closed" || status === "cancel";
}

export function matches(row: Raw, options: Scan) {
  return (
    (!options.keyword ||
      [row.title, row.name, row.id].some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(options.keyword?.toLowerCase() ?? ""),
      )) &&
    (!options.status || row.status === options.status) &&
    (options.priority === undefined || Number(row.pri) === options.priority)
  );
}
export function validDate(value: unknown) {
  const day = String(value ?? "").slice(0, 10);
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) return undefined;
  return new Date(day).toISOString().slice(0, 10) === day ? day : undefined;
}
export function compareTaskDeadline(a: Raw, b: Raw) {
  return (
    (validDate(a.deadline) ?? "9999-99-99").localeCompare(
      validDate(b.deadline) ?? "9999-99-99",
      "en",
      { ignorePunctuation: false },
    ) || compareBugPriority(a, b)
  );
}
function rank(val: unknown) {
  const n = Number(val);
  return n > 0 ? n : Number.MAX_SAFE_INTEGER;
}
export function compareBugPriority(a: Raw, b: Raw): number {
  const byPriority = rank(a.pri) - rank(b.pri);
  if (byPriority !== 0) return byPriority;
  return (asNumber(b.id) ?? 0) - (asNumber(a.id) ?? 0);
}

export function groupTasks(
  tasks: Raw[],
  day: string,
  page: number,
  limit: number,
  webUrl?: string,
) {
  const byDay: { overdue: Raw[]; today: Raw[]; upcoming: Raw[]; unscheduled: Raw[] } = {
    overdue: [],
    today: [],
    upcoming: [],
    unscheduled: [],
  };
  for (const task of tasks) {
    const d = validDate(task.deadline);
    byDay[!d ? "unscheduled" : d < day ? "overdue" : d === day ? "today" : "upcoming"].push(task);
  }
  const start = (page - 1) * limit;
  const groups = Object.fromEntries(
    Object.entries(byDay).map(([name, list]) => [
      name,
      list.slice(start, start + limit).map((t) => summarizeTask(t, webUrl)),
    ]),
  );
  const groupPages = Object.fromEntries(
    Object.entries(byDay).map(([name, list]) => [
      name,
      {
        total: list.length,
        page,
        limit,
        hasMore: start + limit < list.length,
        nextPage: start + limit < list.length ? page + 1 : undefined,
      },
    ]),
  );
  return { groups, groupPages };
}
