# 项目依赖分析

查 JS/TS 模块依赖、循环、方法调用和变更影响。

从仓库根目录运行 `bun run --cwd servers/project-dependency-mcp start`。使用 MCP 客户端时请参阅[配置和样例](../../docs/mcp-extended.md)。

设置 `DEPENDENCY_ROOT` 为代码目录绝对路径。分析基于 TypeScript 编译器和内存文件集合。支持 JS、TS、JSX、TSX 及 CJS、MJS、CTS、MTS。识别相对导入、根 tsconfig 的 paths、常用工作区包入口和字符串形式的动态 import / require。

- `dependency_modules` 列出内部引用和外部包，支持 `{"file":"order.ts"}`。
- `dependency_cycles` 列出存在环的强连通分量，包含类型依赖。
- `dependency_calls` 用 `{"symbol":"quantity"}` 查调用点、调用者和可解析的目标定义。
- `dependency_impact` 用 `{"file":"quantity.ts"}` 反向查找直接和间接受影响的文件，并给出距离及一条来源路径。

同一进程会复用未变更的源文件和 TypeScript 编译结果。源码增删、修改、项目配置或工作区解析发生变化时会重算。查看 `scope.files`、`scope.reused`、`scope.cacheHit`、`scope.elapsedMs` 判断复用情况，必要时传 `refresh: true` 强制重建。

不会执行被分析项目或加载项目插件。单次最多 600 个源文件、10 MB、3 万个调用点，单个文件上限 500 KB。不完整的引用、超限和非字面量动态加载会影响分析。静态分析无法保证覆盖运行期的动态派发、完整打包器配置或第三方依赖内部调用。
