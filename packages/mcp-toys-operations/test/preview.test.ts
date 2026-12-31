import { expect, test } from "bun:test";
import { Previews, redact, successResult } from "../src/index.ts";

test("预览绑定身份、操作、参数和状态，成功执行后不能重放", () => {
  const guard = new Previews();
  const id = guard.check({}, "write", "me", { a: 1, b: 2 }, 1)?.previewId;
  const confirmed = { confirm: true, previewId: id };
  expect(() => guard.check({ confirm: true }, "write", "me", { a: 1, b: 2 }, 1)).toThrow();
  expect(() => guard.check(confirmed, "write", "other", { a: 1, b: 2 }, 1)).toThrow();
  expect(() => guard.check(confirmed, "write", "me", { a: 1, b: 2 }, 2)).toThrow();
  expect(() => guard.check(confirmed, "write", "me", { a: 2, b: 2 }, 1)).toThrow();
  expect(guard.check(confirmed, "write", "me", { b: 2, a: 1 }, 1)).toBeNull();
  expect(() => guard.check(confirmed, "write", "me", { a: 1, b: 2 }, 1)).toThrow();
});
test("已过期预览与嵌套敏感字段", () => {
  const g = new Previews(0);
  const previewId = g.check({}, "save", "me", {})?.previewId;
  expect(() => g.check({ confirm: true, previewId }, "save", "me", {})).toThrow();
  expect(
    JSON.stringify(redact({ x: [{ password: "hidden", refresh_token: "hidden" }] })),
  ).not.toContain("hidden");
  expect(successResult({ partial: true }).structuredContent.operationStatus).toBe("partial");
});

test("业务标题与操作摘要分开返回", () => {
  const task = successResult({ summary: "检查合同", taskGuid: "task1" }).structuredContent;
  expect(task).toMatchObject({ summary: "检查合同", operationSummary: "success" });
});
