import { expect, test } from "bun:test";
import type { CalendarEvent } from "feishu-client";
import { schedule } from "../src/calendar.ts";
import { clients, daily, describe, focus, report, type Source } from "../src/work.ts";

const day = {
  date: "2026-12-24",
  timezone: "Asia/Shanghai",
  workStart: "09:00",
  workEnd: "18:00",
  minMinutes: 45,
};
const options = {
  ...day,
  limit: 20,
  maxSources: 10,
  sources: ["feishu_calendar", "feishu_tasks", "zentao_tasks", "zentao_bugs"] as Source[],
};
function event(start: string, end: string, extras: Partial<CalendarEvent> = {}) {
  return {
    eventId: start,
    summary: "保密标题",
    startTime: `2026-12-24T${start}:00+08:00`,
    endTime: `2026-12-24T${end}:00+08:00`,
    ...extras,
  };
}
test("日程按时区裁剪，重叠、空闲、私密、取消、重复、全天分别处理", () => {
  const events = [
    event("08:00", "09:30"),
    event("10:30", "12:00", { visibility: "private" }),
    event("10:30", "12:00", { visibility: "private" }),
    event("11:30", "13:00"),
    event("14:00", "14:30", { status: "cancelled" }),
    event("15:00", "15:30", { freeBusyStatus: "free" }),
    event("17:30", "19:00"),
  ];
  const result = schedule(events, false, day);
  expect(result.events).toHaveLength(5);
  expect(result.events[1]?.title).toBe("私密日程");
  expect(result.focusSlots?.map((s) => s.minutes)).toEqual([60, 270]);
  expect(
    schedule([{ eventId: "all", startDate: day.date, endDate: "2026-12-25" }], false, day)
      .focusSlots,
  ).toEqual([]);
  expect(schedule([], true, day).focusSlots).toBeNull();
  expect(schedule([{ eventId: "missing" }], false, day).focusSlots).toBeNull();
  expect(() => schedule([], false, { ...day, workStart: day.workEnd })).toThrow();
});
test("时区跨夏令时，按日历日期算时间跨度", () => {
  const a = {
    ...day,
    date: "2026-03-08",
    timezone: "America/New_York",
    workStart: "01:00",
    workEnd: "04:00",
  };
  expect(schedule([], false, a).focusSlots?.[0]?.minutes).toBe(120);
});
test("只配置一侧时保留数据源错误，缺日历不生成虚假空闲", async () => {
  const cfg = clients({});
  const result = await daily(cfg, options);
  expect(result.partial).toBe(true);
  expect(result.agenda?.focusSlots).toBeNull();
  expect(result.coverage).toHaveLength(3);
  await expect(focus(cfg, day)).rejects.toThrow();
  await expect(
    report(cfg, { ...options, start: "2026-01-01", end: "2026-12-01" }),
  ).rejects.toThrow();
});
test("两端联查，飞书分页，归属区分，部分权限，错误响应，完成区间", async () => {
  const ok = (data: unknown) => Response.json({ code: 0, data });
  let malformed = false;
  const service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const u = new URL(req.url),
        p = u.pathname,
        query = u.searchParams;
      if (p.endsWith("/calendars/primary"))
        return ok({ calendars: [{ calendar: { calendar_id: "c" } }] });
      if (p.endsWith("/calendars/c/events"))
        return ok(malformed ? {} : { items: [], has_more: false });
      if (p === "/open-apis/task/v2/tasks") {
        if (query.get("completed") === "true")
          return ok({
            items: [
              { guid: "d1", summary: "完成飞书", completed_at: Date.parse("2026-12-23T17:00Z") },
              { guid: "d2", summary: "区间外", completed_at: Date.parse("2026-12-24T17:00Z") },
            ],
          });
        if (query.get("page_token") === "p2")
          return ok({ items: [{ guid: "f2", summary: "未排期" }] });
        return ok({
          items: [
            {
              guid: "f1",
              summary: "飞书任务",
              due: { timestamp: String(Date.parse("2026-12-23T17:00Z")) },
            },
          ],
          has_more: true,
          page_token: "p2",
        });
      }
      if (p === "/executions") return Response.json({ executions: [{ id: 1 }] });
      if (p === "/executions/1/tasks") {
        const completed = query.get("status") === "all";
        return Response.json({
          tasks: completed
            ? [
                {
                  id: 3,
                  name: "我完成",
                  assignedTo: "other",
                  finishedBy: "me",
                  finishedDate: "2026-12-24 23:59:00",
                  status: "done",
                },
                {
                  id: 4,
                  name: "别人完成",
                  assignedTo: "me",
                  finishedBy: "other",
                  finishedDate: "2026-12-24",
                  status: "done",
                },
                {
                  id: 5,
                  name: "之前完成",
                  finishedBy: "me",
                  finishedDate: "2026-12-23",
                  status: "done",
                },
              ]
            : [
                {
                  id: 1,
                  name: "禅道任务",
                  assignedTo: "me",
                  deadline: "2026-12-23",
                  status: "doing",
                },
              ],
        });
      }
      if (p === "/products") return Response.json({ products: [{ id: 1 }, { id: 2 }] });
      if (p === "/products/1/bugs")
        return Response.json({
          bugs: [
            { id: 3, title: "Bug", assignedTo: "me", deadline: "2026-12-25", status: "active" },
          ],
        });
      return Response.json({ status: "fail", message: "secret-token" }, { status: 403 });
    },
  });
  try {
    const base = service.url.origin;
    const cfg = clients({
      FEISHU_BASE_URL: base,
      FEISHU_USER_TOKEN: "secret-token",
      ZENTAO_TOKEN: "secret-token",
      ZENTAO_ACCOUNT: "me",
      ZENTAO_BASE_URL: base,
    });
    expect(JSON.stringify(describe(cfg))).not.toContain("secret-token");
    const result = await daily(cfg, options);
    expect(result.groups.today.items[0]?.id).toBe("f1");
    expect(result.groups.unscheduled.items[0]?.id).toBe("f2");
    expect(result.groups.overdue.items[0]?.id).toBe("1");
    expect(result.groups.upcoming.items[0]?.id).toBe("3");
    expect(result.partial).toBe(true);
    expect(JSON.stringify(result)).not.toContain("secret-token");
    expect(result.agenda?.focusSlots?.[0]?.minutes).toBe(540);
    malformed = true;
    expect((await daily(cfg, options)).agenda?.focusSlots).toBeNull();
    const summary = await report(cfg, {
      ...options,
      start: day.date,
      end: day.date,
      sources: ["feishu_tasks", "zentao_tasks"],
    });
    expect(summary.partial, JSON.stringify(summary.coverage)).toBe(false);
    expect(summary.total).toBe(2);
    expect(summary.markdown).toContain("我完成");
    expect(summary.markdown).toContain("完成飞书");
    expect(summary.markdown).not.toContain("别人完成");
  } finally {
    service.stop(true);
  }
});
