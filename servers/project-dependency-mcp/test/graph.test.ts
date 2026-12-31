import { expect, test } from "bun:test";
import { join } from "node:path";
import { FileScope } from "mcp-toys-local";
import { analyze, cycles, impact, workspacePaths } from "../src/graph";

test("局部 TS 编译器解析路径别名、动态导入、跨模块调用、环和传递影响", () => {
  const g = analyze(
    new Map([
      ["src/a.ts", "import {bar} from './b';export function foo():number{return bar()}"],
      ["src/b.ts", "import {foo} from '@/a';export function bar():number{return foo()}"],
      ["c.ts", "export * from './src/a.js'"],
      ["entry.ts", "import('./c')"],
      ["broken.js", "require('./missing')"],
    ]),
    { baseUrl: "/repo", paths: { "@/*": ["src/*"] } },
  );
  expect(cycles(g.edges)).toEqual([["src/a.ts", "src/b.ts"]]);
  expect(impact(g.edges, "src/a.ts")).toContainEqual({
    file: "entry.ts",
    distance: 2,
    via: "c.ts",
  });
  expect(g.calls).toContainEqual({
    file: "src/a.ts",
    line: 1,
    caller: "foo",
    callee: "bar",
    target: "src/b.ts",
    targetLine: 1,
  });
  expect(g.unresolved).toEqual(["broken.js → ./missing"]);
  expect(() => impact(g.edges, "unknown")).toThrow();
});

test("通过工作区清单将包名关联到内部入口", async () => {
  const config = new FileScope(join(import.meta.dir, "../../.."), "DEPENDENCY_ROOT", [".json"]);
  const files = new Map([
    ["packages/mcp-toys-kit/src/index.ts", "export const x = 1"],
    ["src.ts", "import {x} from 'mcp-toys-kit'"],
  ]);
  const paths = await workspacePaths(config, files);
  const g = analyze(files, { paths });
  expect(g.edges.get("src.ts")?.has("packages/mcp-toys-kit/src/index.ts")).toBe(true);
});
