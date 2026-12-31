import type { ReminderReceipt, Todo } from '../../types';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** 到期前的提醒档位：`[至少还剩多少毫秒, 提醒间隔]`，从宽到窄匹配。 */
const AHEAD_STEPS: ReadonlyArray<readonly [number, number]> = [
  [3 * DAY_MS, DAY_MS],
  [DAY_MS, 12 * HOUR_MS],
  [6 * HOUR_MS, 4 * HOUR_MS],
  [HOUR_MS, HOUR_MS],
  [15 * MINUTE_MS, 20 * MINUTE_MS],
  [0, 5 * MINUTE_MS],
];

const OVERDUE_FRESH_INTERVAL_MS = 30 * MINUTE_MS;
const OVERDUE_OLD_INTERVAL_MS = 6 * HOUR_MS;
const OVERDUE_STOP_MS = 7 * DAY_MS;
const AHEAD_START_MS = 7 * DAY_MS;
const REMINDER_TEXT_MAX = 18;

/** 按「距到期还有多久」取提醒间隔；Infinity 表示这一阶段不再提醒。 */
export function reminderIntervalMs(remainingMs: number): number {
  if (remainingMs <= 0) {
    const overdueBy = -remainingMs;
    if (overdueBy >= OVERDUE_STOP_MS) return Number.POSITIVE_INFINITY;
    return overdueBy >= DAY_MS ? OVERDUE_OLD_INTERVAL_MS : OVERDUE_FRESH_INTERVAL_MS;
  }
  if (remainingMs > AHEAD_START_MS) return Number.POSITIVE_INFINITY;
  for (const [minRemaining, interval] of AHEAD_STEPS) {
    if (remainingMs >= minRemaining) return interval;
  }
  return 5 * MINUTE_MS;
}

/** 提前提醒不占用到期提醒的时间。稍后只调整提醒时刻。 */
export function nextReminderAt(todo: Todo, now: number): number | null {
  const due = todo.dueAt,
    last = todo.lastRemindedAt;
  if (todo.done || due === null) return null;
  if (todo.snoozeUntil && todo.snoozeUntil > (last ?? 0)) return todo.snoozeUntil;
  if (last === null || last < due) {
    const ahead = due - (todo.aheadMinutes ?? 0) * MINUTE_MS;
    if (now < due && ahead >= todo.createdAt && (last ?? 0) < ahead) return ahead;
    return due;
  }
  const repeat = todo.repeatMinutes;
  if (repeat === 0 || now - due >= OVERDUE_STOP_MS) return null;
  return last + (repeat ? repeat * MINUTE_MS : reminderIntervalMs(due - now));
}
export function recordDelivery(todo: Todo, now: number): Todo {
  const at = nextReminderAt(todo, now);
  if (at === null || at > now || todo.dueAt === null) return todo;
  const version = todo.scheduleVersion ?? 0;
  const kind: ReminderReceipt['kind'] =
    todo.snoozeUntil === at
      ? 'snooze'
      : at < todo.dueAt
        ? 'ahead'
        : at === todo.dueAt
          ? 'deadline'
          : 'overdue';
  if (todo.reminders?.some((r) => r.version === version && r.kind === kind && r.scheduledAt === at))
    return todo;
  return {
    ...todo,
    lastRemindedAt: now,
    failedReminderAt: null,
    snoozeUntil: null,
    reminders: [
      ...(todo.reminders ?? []).slice(-31),
      { version, kind, scheduledAt: at, deliveredAt: now },
    ],
  };
}

export function parseDue(text: string, now = new Date()) {
  const m = text
    .trim()
    .match(
      /^(?:(今天|明天|后天)(?:上午|早上|下午|晚上)?(\d{1,2})(?:点|:|：)(\d{1,2})?|(\d{1,4})(分钟|小时)后)\s*(.+)$/,
    );
  if (!m) return null;
  const d = new Date(now);
  if (m[4]) d.setTime(d.getTime() + Number(m[4]) * MINUTE_MS * (m[5] === '小时' ? 60 : 1));
  else {
    let h = Number(m[2]);
    const min = Number(m[3] ?? 0);
    if (h > 23 || min > 59) return null;
    if (h < 12 && /下午|晚上/.test(text.slice(0, 5))) h += 12;
    d.setDate(d.getDate() + (m[1] === '今天' ? 0 : m[1] === '明天' ? 1 : 2));
    d.setHours(h, min, 0, 0);
  }
  return { dueAt: d.getTime(), text: m[6] ?? text };
}
export type DueReminder = { todo: Todo; at: number };

/** 从清单里挑一条到点的提醒：一拍最多一条，按提醒时刻、再按到期先后。 */
export function pickReminder(todos: readonly Todo[], now: number): DueReminder | null {
  let best: DueReminder | null = null;
  for (const todo of todos) {
    const at = nextReminderAt(todo, now);
    if (at === null || at > now) continue;
    if (best === null || at < best.at) {
      best = { todo, at };
      continue;
    }
    if (at === best.at) {
      const due = todo.dueAt ?? Number.POSITIVE_INFINITY;
      const bestDue = best.todo.dueAt ?? Number.POSITIVE_INFINITY;
      if (due < bestDue) best = { todo, at };
    }
  }
  return best;
}

/** 毫秒差 → 人话（25分钟 / 3小时 / 2天）。 */
export function spanText(ms: number): string {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / MINUTE_MS));
  if (minutes < 60) return `${minutes}分钟`;
  const hours = Math.max(1, Math.round(minutes / 60));
  if (hours < 24) return `${hours}小时`;
  return `${Math.max(1, Math.round(hours / 24))}天`;
}

export function truncateTodoText(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max).join('')}…`;
}

/** 一条提醒的气泡文案。 */
export function reminderText(todo: Todo, now: number): string {
  const label = truncateTodoText(todo.text, REMINDER_TEXT_MAX);
  const dueAt = todo.dueAt ?? now;
  if (dueAt <= now) {
    if (now - dueAt < MINUTE_MS) return `「${label}」到点啦，记得处理`;
    return `「${label}」已经逾期${spanText(now - dueAt)}啦，记得处理`;
  }
  return `「${label}」还有${spanText(dueAt - now)}就到点啦`;
}

/** 展示排序：未完成在前；有手动 order 时按 order，否则到期近的在前、无期限垫底。 */
export function sortTodos(list: readonly Todo[]): Todo[] {
  const manual = list.some((todo) => todo.order !== null && todo.order !== undefined);
  return [...list].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.done) return (b.completedAt ?? 0) - (a.completedAt ?? 0);
    if (manual) {
      const aOrder = a.order ?? Number.MAX_SAFE_INTEGER;
      const bOrder = b.order ?? Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
    }
    const aDue = a.dueAt ?? Number.POSITIVE_INFINITY;
    const bDue = b.dueAt ?? Number.POSITIVE_INFINITY;
    if (aDue !== bDue) return aDue - bDue;
    return a.createdAt - b.createdAt;
  });
}
