import { expect, test } from "bun:test";
import { mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { demo } from "../src/catalog";
import { Runtime } from "../src/runtime";
import { Store } from "../src/store";

test("工作台下载新文件必须先预览，确认一次后只请求一次", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mcp-toys-center-"));
  const target = join(folder, "sample.txt");
  const keys = new Map<string, string>();
  const db = new Store(":memory:", {
    read: (k) => keys.get(k) ?? null,
    write: (k, v) => {
      keys.set(k, v);
    },
    delete: (k) => keys.delete(k),
  });
  let requests = 0;
  const fixture = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      requests++;
      return new Response("local fixture", {
        headers: { "Content-Type": "application/octet-stream" },
      });
    },
  });
  const runtime = new Runtime(db);
  try {
    const c = db.save(
      demo,
      "feishu-work",
      {
        FEISHU_BASE_URL: fixture.url.origin,
        FEISHU_USER_TOKEN: "local-test",
        FEISHU_DOWNLOAD_ROOT: folder,
      },
      true,
      0,
    );
    const call = (extra: Record<string, unknown> = {}) =>
      runtime.call(
        demo,
        c.id,
        "feishu_download_drive_file",
        {
          fileToken: "example",
          outputPath: "sample.txt",
          ...extra,
        },
        c.revision,
      );
    const plan = await call();
    expect(plan.structuredContent?.operationStatus).toBe("preview");
    expect(requests).toBe(0);
    expect(await Bun.file(target).exists()).toBe(false);
    const confirm = { confirm: true, previewId: plan.structuredContent?.previewId };
    expect((await call(confirm)).structuredContent?.operationStatus).toBe("success");
    expect(await Bun.file(target).text()).toBe("local fixture");
    expect((await call(confirm)).isError).toBe(true);
    expect(requests).toBe(1);
    expect(db.audit(demo, "writes")).toHaveLength(3);
  } finally {
    await runtime.sweep(true);
    db.db.close();
    fixture.stop(true);
    await rm(target, { force: true });
    await rmdir(folder);
  }
}, 20000);
