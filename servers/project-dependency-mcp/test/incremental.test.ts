import { expect, test } from "bun:test";
import { mkdtemp, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readGraph } from "../src/graph";

test("修改、配置变更、删除与强制刷新使依赖缓存失效", async () => {
  const root = await mkdtemp(join(tmpdir(), "graph-cache-"));
  const old = process.env.DEPENDENCY_ROOT;
  process.env.DEPENDENCY_ROOT = root;
  try {
    const write = (name: string, text: string) => Bun.write(join(root, name), text);
    await write("dep.ts", "export const demo=123");
    await write("index.ts", 'import {demo} from "./dep"');
    const first = await readGraph();
    expect(first.edges.get("index.ts")?.has("dep.ts")).toBe(true);
    expect((await readGraph()).scope.cacheHit).toBe(true);
    await write("index.ts", 'import {demo} from "alias"');
    expect((await readGraph()).edges.get("index.ts")?.size).toBe(0);
    await write(
      "tsconfig.json",
      '{"compilerOptions":{"baseUrl":".","paths":{"alias":["dep.ts"]}}}',
    );
    expect((await readGraph()).edges.get("index.ts")?.has("dep.ts")).toBe(true);
    await unlink(join(root, "dep.ts"));
    expect((await readGraph()).edges.has("dep.ts")).toBe(false);
    expect((await readGraph(true)).scope.reused).toBe(0);
  } finally {
    if (old === undefined) delete process.env.DEPENDENCY_ROOT;
    else process.env.DEPENDENCY_ROOT = old;
    await rm(root, { recursive: true, force: true });
  }
});
