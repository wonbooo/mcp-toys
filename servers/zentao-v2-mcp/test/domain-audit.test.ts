import { expect, test } from "bun:test";
import { type ZentaoClient, ZentaoError } from "zentao-client";
import { validDate, ZentaoDomain } from "../src/client/domain.ts";

const mock = {
  config: { account: "me", concurrency: 2 },
  getAll: async (path: string) => {
    if (path === "/products" || path === "/executions")
      return { items: [{ id: 1 }, { id: 2 }], truncated: true };
    if (path.includes("/2/")) throw new ZentaoError("no permission", { kind: "auth", status: 403 });
    if (path.includes("bugs"))
      return {
        items: [
          { id: 3, pri: 0 },
          { id: 2, pri: 2 },
        ],
        truncated: false,
      };
    return {
      items: [
        { id: 10, status: "wait", deadline: "0000-00-00" },
        {
          id: 11,
          deadline: "2026-11-10",
          status: "done",
          finishedBy: "me",
          finishedDate: "2026-11-10 20:00:00",
        },
        { id: 12, status: "doing", deadline: "2026-11-11" },
      ],
      truncated: false,
    };
  },
} as unknown as ZentaoClient;
test("待处理按真实期限排序，区分部分失败和当前页是否可续查", async () => {
  const domain = new ZentaoDomain(mock);
  const first = await domain.listMyTasks({ view: "actionable", limit: 1 });
  expect(first.items[0]?.id).toBe(12);
  expect(first.scopeComplete).toBe(false);
  expect(first.hasMore).toBe(true);
  expect(first.issues[0]?.reason).toBe(403);
  const last = await domain.listMyTasks({ view: "actionable", limit: 1, page: 2 });
  expect(last.items[0]?.id).toBe(10);
  expect(last.hasMore).toBe(false);
  expect(last.truncated).toBe(true);
  const done = await domain.listMyTasks({ view: "completed", finishedOn: "2026-11-10" });
  expect(done.items.map((t) => t.id)).toEqual([11]);
  expect(validDate("2026-02-30")).toBeUndefined();
});
test("优先级 0 放在已知优先级后，父级产品目录截断向上传递", async () => {
  const bugs = await new ZentaoDomain(mock).listMyBugs({ scope: "all" });
  expect(bugs.items.map((b) => b.id)).toEqual([2, 3]);
  expect(bugs.partial).toBe(true);
  expect(bugs.sourceListTruncated).toBe(true);
});
