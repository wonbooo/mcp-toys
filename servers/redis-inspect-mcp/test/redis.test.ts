import { expect, test } from "bun:test";
import { allow, sample } from "../src/server";

test("前缀与敏感键限制", () => {
  allow("order:123", ["order:"]);
  expect(() => allow("staff:123", ["order:"])).toThrow();
  expect(() => allow("order:session:123", ["order:"])).toThrow();
  expect(() => allow("all", [""])).toThrow();
});
test("读取缓存时标记缺失、超限与截断，hash 不批量读取", async () => {
  const send = async (c: string) => ({ TYPE: "hash", PTTL: -1, HMGET: ['{"n":7}', "abc"] })[c];
  expect(await sample(send, "order", ["info", "token"])).toMatchObject({
    data: { info: { n: 7 }, token: "[已隐藏]" },
    expiry: "persistent",
  });
  await expect(sample(send, "order", [])).rejects.toThrow();
  expect(await sample(async (c) => (c === "TYPE" ? "none" : -2), "order", [])).toMatchObject({
    missing: true,
  });
  await expect(
    sample(async (c) => (c === "TYPE" ? "string" : 50000), "order", []),
  ).rejects.toThrow();
  const list = await sample(
    async (c) => (c === "TYPE" ? "list" : c === "PTTL" ? 10 : Array(21).fill("hello")),
    "order",
    [],
  );
  expect(list.partial).toBe(true);
  expect(list.data).toHaveLength(20);
});

test("有序集合按需读取分值", async () => {
  const result = await sample(
    async (c, args) =>
      c === "TYPE"
        ? "zset"
        : c === "PTTL"
          ? -1
          : args.includes("WITHSCORES")
            ? ["one", "1", "two", "2"]
            : [],
    "order",
    [],
    true,
  );
  expect(result.data).toEqual([
    { member: "one", score: 1 },
    { member: "two", score: 2 },
  ]);
});
