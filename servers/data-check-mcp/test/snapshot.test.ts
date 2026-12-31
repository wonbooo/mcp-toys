import { expect, test } from "bun:test";
import { bounded, snapshot } from "../src/connection";
import { Reader } from "../src/reader";

test("只读事务两种方言都在异常后回滚，游标值绑定，超限字段不泄露", async () => {
  for (const pg of [true, false]) {
    const seen: string[] = [];
    await expect(
      snapshot(
        pg,
        async (s) => seen.push(s),
        async () => {
          throw new Error("failed");
        },
      ),
    ).rejects.toThrow();
    expect(seen.join(" ")).toContain("READ ONLY");
    expect(seen.at(-1)).toBe("ROLLBACK");
    const r = new Reader(pg, { a: "id" }, async (sql, args) => {
      expect(args).toEqual(["100"]);
      expect(sql).toContain(pg ? "> $1" : "> ?");
      return [];
    });
    await r.select("a", ["id"], {}, "id", 4, 0, "100");
  }
  expect(bounded([{ v: "a".repeat(18000) }])).toMatchObject({
    partial: true,
    items: [{ v: { omitted: true } }],
  });
});
