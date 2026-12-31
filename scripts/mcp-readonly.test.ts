import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { inputEnv, session } from "./mcp-session";

test("四个只读服务支持 stdio 握手、工具发现和实际调用", async () => {
  const root = await mkdtemp(join(tmpdir(), "toys-stdio-"));
  try {
    const init = Bun.spawnSync(["git", "init", "--initial-branch=demo"], {
      cwd: root,
      env: inputEnv,
    });
    expect(init.exitCode).toBe(0);
    await Bun.write(join(root, "a.csv"), "编码,数量\n001,2\n");
    await Bun.write(join(root, "b.csv"), "编码,数量\n001,1\n");
    await Bun.write(join(root, "order.log"), "2026-12-24 10:20:00 ERROR traceId=demo-9 failed");
    await session("git-delivery-mcp", root, 6, async (call) => {
      expect(await call("git_delivery_overview")).toMatchObject({
        items: [{ branch: "demo" }],
        partial: false,
      });
      expect(await call("git_delivery_issue", { ticket: "12345", refs: ["HEAD"] })).toMatchObject({
        operationStatus: "success",
        items: [],
      });
    });
    await session("sheet-reconcile-mcp", root, 5, async (call) => {
      expect(
        await call("sheet_reconcile", {
          left: { file: "a.csv" },
          right: { file: "b.csv" },
          keys: [{ left: "编码" }],
          fields: [{ left: "数量", mode: "decimal" }],
        }),
      ).toMatchObject({
        matched: 0,
        items: [{ kind: "different", key: ["001"], details: [{ rightMinusLeft: "-1" }] }],
      });
    });
    await session("log-triage-mcp", root, 5, async (call) => {
      expect(await call("log_trace", { files: ["order.log"], traceId: "demo-9" })).toMatchObject({
        total: 1,
        items: [{ line: 1, level: "ERROR" }],
      });
    });
    await session("feishu-zentao-brief-mcp", root, 4, async (call) => {
      expect(await call("work_sources")).toMatchObject({
        feishu: { configured: false },
        zentao: { configured: false },
      });
      expect(await call("work_daily_brief")).toMatchObject({
        partial: true,
        agenda: { focusSlots: null },
      });
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
