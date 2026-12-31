import { expect, test } from "bun:test";
import { groupTasks } from "../../../packages/zentao-client/src/scan";
import { verify } from "../src/verify";

test("回读字段缺失不能宣告完成", () => {
  expect(
    verify(
      { openedBuild: ["new"], module: 4, type: "test", consumed: 1, assignedTo: "Ann" },
      { openedBuild: "old", consumed: "1.00", assignedTo: "ann" },
    ),
  ).toMatchObject({
    partial: true,
    verifiedFields: ["consumed", "assignedTo"],
    mismatchedFields: ["openedBuild"],
    unverifiedFields: ["module", "type"],
  });
  expect(verify({ openedBuild: ["a", "b"] }, { openedBuild: "b,a" }).partial).toBe(false);
});
test("按分组独立分页", () => {
  const { groups, groupPages } = groupTasks(
    [{ deadline: "2026-01-01" }, { deadline: "2026-01-02" }, { deadline: "2026-01-02" }],
    "2026-01-02",
    1,
    1,
  );
  expect(groups.today).toHaveLength(1);
  expect(groupPages.today).toMatchObject({ total: 2, nextPage: 2 });
});
