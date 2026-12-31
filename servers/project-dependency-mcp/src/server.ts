import { paging, server, short, tool } from "mcp-toys-kit";
import { pageOf } from "mcp-toys-operations";
import { z } from "zod";
import { cycles, impact, readGraph } from "./graph";
export function createServer() {
  const mcp = server("project-dependency-mcp");
  const page = { ...paging, refresh: z.boolean().default(false) };
  const scoped = { ...page, file: short.optional() };
  tool(
    mcp,
    "dependency_modules",
    "列出 JS/TS 项目内部静态依赖、外部引入和未解析的相对路径。",
    scoped,
    async (a) => {
      const g = await readGraph(a.refresh);
      const rows = [...g.edges]
        .filter(([file]) => !a.file || file === a.file)
        .map(([file, refs]) => ({ file, imports: [...refs] }));
      return {
        scope: g.scope,
        partial:
          g.partial || g.scope.partial || g.external.length > 100 || g.unresolved.length > 100,
        external: g.external.slice(0, 100),
        unresolved: g.unresolved.slice(0, 100),
        ...pageOf(rows, a.page, a.limit),
      };
    },
  );
  tool(mcp, "dependency_cycles", "找出存在循环引用的模块组，包含类型导入。", page, async (a) => {
    const g = await readGraph(a.refresh);
    return {
      scope: g.scope,
      partial: g.partial || g.scope.partial,
      ...pageOf(cycles(g.edges), a.page, a.limit),
    };
  });
  tool(
    mcp,
    "dependency_calls",
    "查询方法调用点、调用者和静态可解析的定义位置。",
    { ...scoped, symbol: short.optional() },
    async (a) => {
      const g = await readGraph(a.refresh);
      const rows = g.calls.filter(
        (r) =>
          (!a.file || r.file === a.file || r.target === a.file) &&
          (!a.symbol || r.caller === a.symbol || r.callee === a.symbol),
      );
      return {
        scope: g.scope,
        partial: g.partial || g.scope.partial,
        ...pageOf(rows, a.page, a.limit),
      };
    },
  );
  tool(
    mcp,
    "dependency_impact",
    "沿引用反向查找受变更影响的直接和间接模块。",
    { file: short, ...page },
    async (a) => {
      const g = await readGraph(a.refresh);
      return {
        scope: g.scope,
        partial: g.partial || g.scope.partial,
        ...pageOf(impact(g.edges, a.file), a.page, a.limit),
      };
    },
  );
  return mcp;
}
