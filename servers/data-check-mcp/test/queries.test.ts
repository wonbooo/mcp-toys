import { expect, test } from "bun:test";
import { Reader } from "../src/server";

for (const pg of [true, false]) {
  test(`${pg ? "PostgreSQL" : "MySQL"} 只绑定值并限制查询字段、排序、表名与行数`, async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const db = new Reader(pg, { orders: "id,name,cancelled_at" }, async (sql, params) => {
      calls.push({ sql, params });
      return [];
    });
    await db.select(
      "orders",
      ["id", "name"],
      { name: "O'Reilly", cancelled_at: null },
      "id",
      11,
      20,
    );
    expect(calls[0]?.sql).toBe(
      pg
        ? 'SELECT "id","name" FROM "public"."orders" WHERE "name" = $1 AND "cancelled_at" IS NULL ORDER BY "id" LIMIT 11 OFFSET 20'
        : "SELECT `id`,`name` FROM `orders` WHERE `name` = ? AND `cancelled_at` IS NULL ORDER BY `id` LIMIT 11 OFFSET 20",
    );
    expect(calls[0]?.params).toEqual(["O'Reilly"]);
    for (const [table, col, order] of [
      ["other", "id", "id"],
      ["orders", "password", "id"],
      ["orders", "id", "id desc"],
    ] as const)
      expect(() => db.select(table, [col], {}, order, 5, 0)).toThrow();
    expect(() => db.select("orders", ["id"], {}, "id", 99, 0)).toThrow();
    expect(calls.length).toBe(1);
    await db.describe("orders");
    expect(calls[1]?.params).toEqual(pg ? ["orders", "public"] : ["orders"]);
    expect(calls[2]?.sql).toContain(pg ? "pg_indexes" : "statistics");
  });
}
test("错误的授权配置不给出敏感值", () => {
  const db = new Reader(false, { users: "id,accessToken" }, async () => []);
  expect(() => db.columns("users")).toThrow();
  expect(() => db.columns("constructor")).toThrow();
});
