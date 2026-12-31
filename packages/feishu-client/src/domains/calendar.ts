import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { formatTimestamp, toEpochSeconds, toRfc3339 } from "../time.ts";
import { asArray, asNumber, asString, isRecord, type Raw } from "../util.ts";

export type EventVisibility = "default" | "public" | "private";
export type EventFreeBusyStatus = "busy" | "free";

export interface CalendarEvent {
  eventId: string;
  calendarId?: string;
  summary?: string;
  description?: string;
  startTime?: string;
  endTime?: string;
  startDate?: string;
  endDate?: string;
  timezone?: string;
  status?: string;
  location?: string;
  visibility?: string;
  freeBusyStatus?: string;
  organizer?: string;
  attendeeCount?: number;
  attendeeError?: string;
  appLink?: string;
  recurringEventId?: string;
}

export interface ListEventsOptions {
  calendarId?: string;
  startTime?: string | number;
  endTime?: string | number;
  limit?: number;
}

export interface CreateEventInput {
  calendarId?: string;
  summary: string;
  description?: string;
  startTime: string | number;
  endTime: string | number;
  timezone?: string;
  location?: string;
  visibility?: EventVisibility;
  freeBusyStatus?: EventFreeBusyStatus;
  attendees?: string[];
  needNotification?: boolean;
}

export interface FreeBusySlot {
  startTime: string;
  endTime: string;
  rsvpStatus?: string;
}

export class CalendarApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async getPrimaryCalendarId(): Promise<string> {
    const data = await this.api.post<Raw>("/open-apis/calendar/v4/calendars/primary", undefined, {
      query: { user_id_type: "open_id" },
      tokenType: "user",
    });
    const calendars = asArray(data.calendars);
    const first = calendars.find(isRecord);
    const calendar = first && isRecord(first.calendar) ? first.calendar : undefined;
    const calendarId = calendar ? asString(calendar.calendar_id) : undefined;
    if (!calendarId) {
      throw new FeishuError("没有取到主日历 ID，请确认已用用户身份登录。", {
        kind: "api",
        detail: data,
      });
    }
    return calendarId;
  }

  async listEvents(options: ListEventsOptions = {}): Promise<{
    calendarId: string;
    items: CalendarEvent[];
    truncated: boolean;
  }> {
    const calendarId = options.calendarId ?? (await this.getPrimaryCalendarId());
    const start = toEpochSeconds(options.startTime, Math.floor(Date.now() / 1000));
    const end = toEpochSeconds(options.endTime, start + 7 * 24 * 3600);

    if (end <= start) {
      throw new FeishuError("endTime 必须晚于 startTime。", { kind: "config" });
    }

    // 带 start_time/end_time 时接口不支持分页，一次性返回，超出 page_size 会截断。
    // 接口要求 page_size 至少 50，因此先多取，再按 limit 截断。
    const limit = clamp(options.limit ?? 100, 1, 1000);
    const data = await this.api.get<Raw>(
      `/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        query: {
          start_time: start,
          end_time: end,
          page_size: Math.max(limit, 50),
          user_id_type: "open_id",
        },
        tokenType: "auto",
      },
    );

    if (!Array.isArray(data.items) || !data.items.every(isRecord)) {
      throw new FeishuError("日程列表响应缺失或无效，无法判断空闲时段。", { kind: "api" });
    }
    const items = data.items.map(normalizeEvent);
    return {
      calendarId,
      items: items.slice(0, limit),
      truncated: data.has_more === true || items.length > limit,
    };
  }

  async createEvent(input: CreateEventInput): Promise<CalendarEvent> {
    const calendarId = input.calendarId ?? (await this.getPrimaryCalendarId());
    const timezone = input.timezone ?? "Asia/Shanghai";
    const start = toEpochSeconds(input.startTime, undefined, timezone);
    const end = toEpochSeconds(input.endTime, undefined, timezone);
    if (end <= start) {
      throw new FeishuError("endTime 必须晚于 startTime。", { kind: "config" });
    }

    const data = await this.api.post<Raw>(
      `/open-apis/calendar/v4/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        summary: input.summary,
        description: input.description,
        start_time: { timestamp: String(start), timezone },
        end_time: { timestamp: String(end), timezone },
        location: input.location ? { name: input.location } : undefined,
        visibility: input.visibility,
        free_busy_status: input.freeBusyStatus,
        need_notification: input.needNotification,
      },
      { query: { user_id_type: "open_id" }, tokenType: "user" },
    );
    const event = normalizeEvent(isRecord(data.event) ? data.event : data);
    if (!event.eventId)
      throw new FeishuError("日程编号缺失，创建结果未知，先查询日历确认。", { kind: "api" });
    event.calendarId = calendarId;

    if (input.attendees?.length) {
      try {
        await this.api.post<Raw>(
          `/open-apis/calendar/v4/calendars/${encodeURIComponent(
            calendarId,
          )}/events/${encodeURIComponent(event.eventId)}/attendees`,
          {
            need_notification: input.needNotification,
            attendees: input.attendees.map((userId) => ({
              type: "user",
              user_id: userId,
            })),
          },
          { query: { user_id_type: "open_id" }, tokenType: "user" },
        );
        event.attendeeCount = input.attendees.length;
      } catch (error) {
        // 日程已经创建成功，参与人失败时把事件和错误一起返回，避免重试创建出重复日程。
        event.attendeeError = error instanceof Error ? error.message : String(error);
      }
    }

    return event;
  }

  async freebusy(input: {
    userId?: string;
    startTime: string | number;
    endTime: string | number;
    onlyBusy?: boolean;
  }): Promise<{ items: FreeBusySlot[] }> {
    const timeMin = toRfc3339(input.startTime);
    const timeMax = toRfc3339(input.endTime);
    if (Date.parse(timeMax) <= Date.parse(timeMin)) {
      throw new FeishuError("endTime 必须晚于 startTime。", { kind: "config" });
    }

    // freebusy 接口必须传 user_id；不指定用户时用当前登录用户。
    const userId = input.userId ?? (await this.currentUserId());
    const data = await this.api.post<Raw>(
      "/open-apis/calendar/v4/freebusy/list",
      {
        time_min: timeMin,
        time_max: timeMax,
        user_id: userId,
        only_busy: input.onlyBusy ?? true,
      },
      {
        query: { user_id_type: "open_id" },
        tokenType: input.userId ? "auto" : "user",
      },
    );

    return {
      items: asArray(data.freebusy_list)
        .filter(isRecord)
        .map((slot) => ({
          startTime: formatTimestamp(asString(slot.start_time)) ?? "",
          endTime: formatTimestamp(asString(slot.end_time)) ?? "",
          rsvpStatus: asString(slot.rsvp_status),
        })),
    };
  }

  private async currentUserId(): Promise<string> {
    const user = await this.api.get<Raw>("/open-apis/authen/v1/user_info", {
      tokenType: "user",
    });
    const openId = asString(user.open_id);
    if (!openId) {
      throw new FeishuError("无法获取当前用户 open_id，请重新登录。", { kind: "auth" });
    }
    return openId;
  }
}

function normalizeEvent(raw: Raw): CalendarEvent {
  const start = isRecord(raw.start_time) ? raw.start_time : undefined;
  const end = isRecord(raw.end_time) ? raw.end_time : undefined;
  const location = isRecord(raw.location) ? raw.location : undefined;
  const attendees = asArray(raw.attendees);

  return {
    eventId: asString(raw.event_id) ?? "",
    summary: asString(raw.summary),
    description: asString(raw.description),
    startTime: timeInfoValue(start),
    endTime: timeInfoValue(end),
    startDate: start ? asString(start.date) : undefined,
    endDate: end ? asString(end.date) : undefined,
    timezone: start ? asString(start.timezone) : undefined,
    status: asString(raw.status),
    location: location ? (asString(location.name) ?? asString(location.address)) : undefined,
    visibility: asString(raw.visibility),
    freeBusyStatus: asString(raw.free_busy_status),
    organizer: isRecord(raw.event_organizer)
      ? asString(raw.event_organizer.display_name)
      : undefined,
    attendeeCount: attendees.length > 0 ? attendees.length : asNumber(raw.attendee_count),
    appLink: asString(raw.app_link),
    recurringEventId: asString(raw.recurring_event_id),
  };
}

function timeInfoValue(info: Raw | undefined): string | undefined {
  if (!info) return undefined;
  const timestamp = asString(info.timestamp) ?? asNumber(info.timestamp)?.toString();
  if (timestamp) return formatTimestamp(timestamp);
  return asString(info.date);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
