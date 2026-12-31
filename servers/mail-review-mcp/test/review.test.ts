import { expect, test } from "bun:test";
import { candidates, readFolders } from "../src/server";

test("仅按主题、联系人和时间提示候选，不能断言已回复", () => {
  const m = { subject: "会议", from: "a@example.org", date: "2026-01-01" };
  const reply = { id: "2", subject: "Re: 会议", recipients: [m.from], date: "2026-01-02" };
  expect(
    candidates(m, [reply, { ...reply, date: "2025-12-31" }, { ...reply, recipients: [] }]),
  ).toMatchObject([{ id: "2", verified: false }]);
});
test("头部检索不取正文，UIDVALIDITY 变化不取旧目标", async () => {
  const client = {
    mailboxOpen: async () => ({ exists: 1, uidValidity: 2 }),
    async *fetch(_: string, o: { source?: unknown }) {
      expect(o.source).toBeUndefined();
      yield { uid: 1, size: 17, headers: Buffer.from("Subject: x") };
    },
  };
  const c = client as unknown as Parameters<typeof readFolders>[0];
  expect((await readFolders(c, ["Inbox", "Sent"], "headers")).sources).toHaveLength(2);
  expect((await readFolders(c, ["Inbox", "Sent"], "body", "expired")).sources).toHaveLength(0);
});
