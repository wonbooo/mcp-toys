import { expect, test } from "bun:test";
import { readFolders } from "../src/server";

test("IMAP 只读打开两个文件夹，先查大小并跳过超限附件，按 UID 拉取正文", async () => {
  const folders: string[] = [];
  const client = {
    async mailboxOpen(name: string, opts: { readOnly: boolean }) {
      expect(opts.readOnly).toBe(true);
      folders.push(name);
      return { exists: 51, uidValidity: 7n };
    },
    async *fetch(range: string | number[], spec: { source?: unknown }, opts?: { uid?: boolean }) {
      if (!spec.source) {
        expect(range).toBe("2:*");
        yield { uid: 12, size: 3 };
        yield { uid: 15, size: 2_000_000 };
      } else {
        expect(range).toEqual([12]);
        expect(opts?.uid).toBe(true);
        yield { uid: 12, size: 3, source: Buffer.from("abc") };
      }
    },
  };
  const result = await readFolders(client as unknown as Parameters<typeof readFolders>[0], [
    "INBOX",
    "Sent",
  ]);
  expect(folders).toEqual(["INBOX", "Sent"]);
  expect(result.partial).toBe(true);
  expect(result.sources.map((m) => m.sent)).toEqual([false, true]);
});
