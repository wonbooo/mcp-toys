import { expect, test } from "bun:test";
import { type FeishuClient, toEpochSeconds } from "feishu-client";
import { createWriteGate } from "../src/operations";

test("无偏移的时间按日程时区解释，并拒绝跳变和重复时刻", () => {
  const ny = (s: string) => toEpochSeconds(s, undefined, "America/New_York");
  expect(ny("2027-01-01T09:00:00")).toBe(ny("2027-01-01T14:00:00Z"));
  expect(() => ny("2027-03-14T02:10")).toThrow();
  expect(() => ny("2027-11-07T01:10")).toThrow();
});
test("表格、单条与批量更新的预览漂移均阻止写入，写入被忽略时报告部分成功", async () => {
  let value = "A",
    writes = 0;
  const gate = createWriteGate(
    {
      api: { tokens: { principal: async () => "user" } },
      sheets: { readValues: async () => ({ values: [[value]] }) },
      bitable: { getRecord: async () => ({ fields: { a: value } }) },
    } as unknown as FeishuClient,
    { enableWrite: true },
  );
  for (const action of ["write_sheet", "bitable_update_record", "bitable_batch_records"]) {
    const record = { recordId: "r", fields: { a: "C" } };
    const run = async (previewId?: string) =>
      gate(
        {
          ...record,
          action: "update",
          records: [record],
          values: [["C"]],
          previewId,
          confirm: !!previewId,
        } as { previewId?: string },
        action,
        {},
        async () => ({ writes: ++writes }),
      );
    value = "A";
    const preview = (await run()) as { previewId: string };
    expect(preview).toMatchObject({ before: { overwritten: 1 } });
    value = "B";
    const count = writes;
    await expect(run(preview.previewId)).rejects.toThrow("变化");
    expect(writes).toBe(count);
    const retry = (await run()) as { previewId: string };
    expect(await run(retry.previewId)).toMatchObject({ partial: true, needsReview: true });
  }
});
