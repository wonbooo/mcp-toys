import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileScope } from "mcp-toys-local";
import { mask, type Query, search, tail, topErrors } from "../src/logs.ts";

const root = await mkdtemp(join(tmpdir(), "mcp-triage-"));
afterAll(() => rm(root, { force: true, recursive: true }));
const scope = new FileScope(root, "TEST", [".log", ".jsonl"]);
const options: Query = {
  files: ["app.log", "web.jsonl"],
  page: 1,
  limit: 20,
  encoding: "utf-8",
  timezone: "Asia/Shanghai",
};
await Bun.write(
  join(root, "app.log"),
  [
    "2026-12-24 09:01:00 ERROR traceId=abc-1 order 12345 failed",
    "  at Store.update(Ledger.java:32)",
    "Caused by: missing item",
    "2026-12-24 09:01:02 ERROR traceId=abc-13 order 12346 failed",
    "2026-12-24 09:01:05 WARN Authorization: Bearer verySecret",
    "undated line abc-1",
  ].join("\n"),
);
await Bun.write(
  join(root, "web.jsonl"),
  JSON.stringify({
    timestamp: "2026-12-24T01:00:55Z",
    level: "INFO",
    traceId: "abc-1",
    message: "start",
    secret: "do-not-print",
    nested: { access_token: "secret-token" },
  }),
);
test("跨文件时间排序、保留堆栈、精确请求号和敏感信息过滤", async () => {
  const result = await search(scope, { ...options, traceId: "abc-1" });
  expect(result.total).toBe(3);
  expect(result.spanMs).toBe(5000);
  expect(result.items.map((i) => i.line)).toEqual([1, 1, 6]);
  expect(result.items[1]?.endLine).toBe(3);
  expect(result.items[1]?.text).toContain("Caused by:");
  expect(JSON.stringify(result)).not.toMatch(/do-not-print|secret-token|abc-13/);
  expect((await search(scope, { ...options, keyword: "verySecret" })).total).toBe(0);
  expect(
    mask("phone 13812345678 user@example.com password='some secret' access_token=abc"),
  ).not.toMatch(/13812345678|user@example.com|some secret|abc/);
});
test("按时间左闭右开筛选，无时间记录单独提示，翻页不漏行", async () => {
  const first = await search(scope, {
    ...options,
    from: "2026-12-24T09:00:00+08:00",
    until: "2026-12-24T01:01:02Z",
    limit: 1,
  });
  expect(first).toMatchObject({ undated: 1, partial: true, total: 2, nextPage: 2 });
  expect((await search(scope, { ...options, page: 2, limit: 1 })).items[0]?.line).toBe(1);
  await expect(search(scope, { ...options, timezone: "Broken/Zone" })).rejects.toThrow();
});
test("错误按模板合并，警告按需纳入", async () => {
  const top = await topErrors(scope, options);
  expect(top).toMatchObject({ matched: 2, total: 1 });
  expect(top.items[0]?.count).toBe(2);
  expect((await topErrors(scope, { ...options, includeWarnings: true })).matched).toBe(3);
});

test("大文件仅读末尾，按整行切割多字节字符，关键字过滤后仍保留末行位置", async () => {
  const file = "big.log";
  await Bun.write(
    join(root, file),
    `${"测试行\n".repeat(110000)}request=demo token=hidden\nlast line\n`,
  );
  const result = await tail(scope, { file, encoding: "utf-8", limit: 2, keyword: "request" });
  expect(result.windowStartsAtByte).toBeGreaterThan(0);
  expect(result.items).toEqual([{ fromEnd: 2, text: "request=demo token=***", clipped: false }]);
  expect(result.earlierLinesPossible).toBe(true);
});
