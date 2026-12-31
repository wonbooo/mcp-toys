import { expect, test } from "bun:test";
import { collectPages } from "../src/pager";

test("上游忽略 page_size 时 150 条每次只取 2 条仍可全部续查", async () => {
  const rows = Array.from({ length: 150 }, (_, i) => i + 1);
  let pageToken: string | undefined;
  const result: number[] = [];
  do {
    const page = await collectPages({
      limit: 2,
      pageSize: 100,
      pageToken,
      map: Number,
      load: async (_, token) =>
        token
          ? { items: rows.slice(100) }
          : { items: rows.slice(0, 100), has_more: true, page_token: "more" },
    });
    result.push(...page.items);
    pageToken = page.nextPageToken;
  } while (pageToken && result.length < 200);
  expect(result).toEqual(rows);
});
test("响应缺字段、令牌空缺或重复时明确失败", async () => {
  for (const data of [
    {},
    { items: [], has_more: true },
    { items: [1], has_more: true, page_token: "repeat" },
  ]) {
    await expect(
      collectPages({ limit: 5, pageSize: 10, map: Number, load: async () => data }),
    ).rejects.toThrow();
  }
});
