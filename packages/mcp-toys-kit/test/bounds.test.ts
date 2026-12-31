import { expect, test } from "bun:test";
import { Previews } from "mcp-toys-operations";
import { differences, endpoint, http, safe } from "../src";

test("限制 HTTP 来源、前缀与重定向、响应大小", async () => {
  expect(endpoint("http://localhost/prefix", "/part").pathname).toBe("/prefix/part");
  for (const path of ["//invalid", "/../outside", "/%2e%2e/outside", "/a?b"])
    expect(() => endpoint("https://example.invalid/base", path)).toThrow();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (req) =>
      new URL(req.url).pathname === "/redirect"
        ? Response.redirect(new URL("/", req.url).href)
        : new Response("too large"),
  });
  try {
    await expect(http(new URL("/redirect", server.url))).rejects.toThrow();
    await expect(http(server.url, {}, 3)).rejects.toThrow();
  } finally {
    server.stop(true);
  }
});
test("对比只返回脱敏字段，区分不存在与 null，超限时不宣称一致", () => {
  expect(
    JSON.stringify(
      safe({
        token: "sensitive",
        url: "https://u:sensitive@host",
        body: ["password=sensitive", "Bearer sensitive"],
      }),
    ),
  ).not.toContain("sensitive");
  const delta = differences({ a: null, b: false }, { b: true }, 1);
  expect(delta).toMatchObject({
    partial: true,
    equal: false,
    items: [{ change: "removed", path: "/a" }],
  });
});

test("已到期的操作预览必须重建", () => {
  const p = new Previews(0);
  const preview = p.check({}, "add", "Deskling", { text: "demo" });
  expect(() =>
    p.check({ confirm: true, previewId: preview?.previewId }, "add", "Deskling", { text: "demo" }),
  ).toThrow();
});
