import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decode, FileScope } from "../src/index.ts";

test("文件服务拒绝越界路径、软链接、非目标扩展和超限文件", async () => {
  const root = await mkdtemp(join(tmpdir(), "mcp-toys-files-"));
  try {
    await mkdir(join(root, "inside"));
    await Bun.write(join(root, "inside", "one.log"), "中文");
    await Bun.write(join(root, ".hidden.log"), "hidden");
    await Bun.write(join(root, "not.csv"), "test");
    await symlink(
      join(root, "inside"),
      join(root, "link"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const scope = new FileScope(root, "TEST", [".log"]);
    expect((await scope.list("", 1, 10)).items).toEqual([{ kind: "directory", path: "inside" }]);
    for (const name of [
      ".hidden.log",
      "inside/../inside/one.log",
      "link/one.log",
      "not.csv",
      "C:\\foo.log",
      "/etc/x.log",
      "inside/one.log:x.log",
    ])
      await expect(scope.read(name, 100)).rejects.toThrow();
    await expect(scope.read("inside/one.log", 4)).rejects.toThrow();
    expect(decode((await scope.read("inside/one.log", 8)).bytes, "utf-8")).toBe("中文");
    await expect(new FileScope(undefined, "TEST", [".log"]).list("", 1, 10)).rejects.toThrow(
      "TEST",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
