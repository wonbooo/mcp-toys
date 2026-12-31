import type { CalendarEvent, FeishuClient } from "feishu-client";
import { InputError } from "mcp-toys-operations";
export function dayIn(zone: string, value?: string) {
  try {
    const day = value ? Temporal.PlainDate.from(value) : Temporal.Now.plainDateISO(zone);
    day.toZonedDateTime(zone);
    return day;
  } catch {
    throw new InputError("日期或时区无效，请使用 YYYY-MM-DD 和 Asia/Shanghai 这类时区。");
  }
}
export function localDate(value: string | undefined, zone: string) {
  if (!value) return undefined;
  try {
    return Temporal.Instant.from(value).toZonedDateTimeISO(zone).toPlainDate().toString();
  } catch {
    return undefined;
  }
}
type Window = {
  start: number;
  end: number;
  title: string;
  id: string;
  busy: boolean;
  allDay: boolean;
};
const localStamp = (ms: number, zone: string) =>
  Temporal.Instant.fromEpochMilliseconds(ms)
    .toZonedDateTimeISO(zone)
    .toString({ timeZoneName: "never", smallestUnit: "second" });
export function normalizeEvents(events: CalendarEvent[], day: Temporal.PlainDate, zone: string) {
  const lower = day.toZonedDateTime(zone).epochMilliseconds;
  const upper = day.add({ days: 1 }).toZonedDateTime(zone).epochMilliseconds;
  const list: Window[] = [];
  let invalid = 0;
  const known = new Set<string>();
  for (const e of events) {
    if (["cancelled", "canceled"].includes(e.status ?? "")) continue;
    try {
      const start = e.startDate
        ? Temporal.PlainDate.from(e.startDate).toZonedDateTime(zone).epochMilliseconds
        : Temporal.Instant.from(e.startTime ?? "").epochMilliseconds;
      const end = e.endDate
        ? Temporal.PlainDate.from(e.endDate).toZonedDateTime(zone).epochMilliseconds
        : Temporal.Instant.from(e.endTime ?? "").epochMilliseconds;
      if (!e.eventId || start >= end) {
        invalid++;
        continue;
      }
      if (end <= lower || start >= upper) continue;
      const key = JSON.stringify([e.eventId, start, end]);
      if (known.has(key)) continue;
      known.add(key);
      list.push({
        start,
        end,
        id: e.eventId,
        title: e.visibility === "private" ? "私密日程" : (e.summary?.slice(0, 220) ?? "忙碌"),
        busy: e.freeBusyStatus !== "free",
        allDay: !!e.startDate,
      });
    } catch {
      invalid++;
    }
  }
  list.sort((a, b) => a.start - b.start || a.end - b.end);
  return { list, invalid };
}
export type CalendarOptions = {
  timezone: string;
  date?: string;
  calendarId?: string;
  workStart: string;
  workEnd: string;
  minMinutes: number;
};
function hours(day: Temporal.PlainDate, a: CalendarOptions) {
  try {
    const ms = (time: string) =>
      day.toPlainDateTime(time).toZonedDateTime(a.timezone, { disambiguation: "reject" })
        .epochMilliseconds;
    const start = ms(a.workStart),
      end = ms(a.workEnd);
    if (start >= end) throw new Error();
    return { start, end };
  } catch {
    throw new InputError("请使用同一天内有效的工作时段，结束时间必须晚于开始时间。");
  }
}
export function validateHours(a: CalendarOptions) {
  return hours(dayIn(a.timezone, a.date), a);
}
export function schedule(events: CalendarEvent[], truncated: boolean, a: CalendarOptions) {
  const { timezone: zone } = a;
  const day = dayIn(zone, a.date);
  const { start, end } = hours(day, a);
  const { list, invalid } = normalizeEvents(events, day, zone);
  const partial = truncated || invalid > 0;
  const gaps = [];
  let cursor = start;
  const slot = (left: number, right: number) => ({
    start: localStamp(left, zone),
    end: localStamp(right, zone),
    minutes: Math.floor((right - left) / 60000),
  });
  if (!partial) {
    for (const event of list) {
      if (!event.busy || event.end <= start || event.start >= end) continue;
      if (event.start - cursor >= a.minMinutes * 60000) gaps.push(slot(cursor, event.start));
      cursor = Math.max(cursor, event.end);
    }
    if (end - cursor >= a.minMinutes * 60000) gaps.push(slot(cursor, end));
  }
  return {
    date: day.toString(),
    timezone: zone,
    partial,
    truncated,
    invalid,
    events: list.map((e) => ({
      id: e.id,
      title: e.title,
      busy: e.busy,
      allDay: e.allDay,
      ...slot(e.start, e.end),
    })),
    focusSlots: partial ? null : gaps,
    notice: partial
      ? "日程不完整，暂不推断空闲时间。"
      : "时段仅依据所选日历的忙碌日程推算，不会自动预约。",
  };
}
export async function calendar(client: FeishuClient, a: CalendarOptions) {
  const day = dayIn(a.timezone, a.date);
  const result = await client.calendar.listEvents({
    calendarId: a.calendarId,
    startTime: day.toZonedDateTime(a.timezone).epochMilliseconds,
    endTime: day.add({ days: 1 }).toZonedDateTime(a.timezone).epochMilliseconds,
    limit: 300,
  });
  return {
    calendarId: result.calendarId,
    ...schedule(result.items, result.truncated, { ...a, date: day.toString() }),
  };
}
