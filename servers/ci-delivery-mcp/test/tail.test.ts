import { expect, test } from "bun:test";
import { logTail } from "../src/tail";

test("超长 CI 日志只保留完整尾行并脱敏", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      new Response(`${"test\n".repeat(1300000)}Cookie: x=light; session=fixture\n错误 error\n`),
  });
  try {
    const result = await logTail(server.url, {}, 2);
    expect(result.partial).toBe(true);
    expect(result.items.at(-1)).toMatchObject({ failure: true, line: 1300002 });
    expect(JSON.stringify(result)).not.toContain("fixture");
  } finally {
    server.stop(true);
  }
});
