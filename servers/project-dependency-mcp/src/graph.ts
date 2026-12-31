import { posix } from "node:path";
import { decode, FileScope } from "mcp-toys-local";
import { InputError } from "mcp-toys-operations";
import ts from "typescript-parser-api";

const types = [".js", ".ts", ".jsx", ".tsx", ".mts", ".cts", ".cjs", ".mjs"];
// 从已扫描文件的父目录中定位工作区，避免展开配置中的任意文件系统路径。
export async function workspacePaths(config: FileScope, files: Map<string, string>) {
  const paths: Record<string, string[]> = Object.create(null);
  const manifest = async (file: string) =>
    JSON.parse(decode((await config.read(file, 200_000)).bytes, "utf-8"));
  const root = await manifest("package.json").catch(() => undefined);
  const globs = root?.workspaces?.packages ?? root?.workspaces;
  if (!Array.isArray(globs)) return paths;
  const patterns = globs
    .slice(0, 100)
    .filter((s): s is string => typeof s === "string" && !s.startsWith("!"))
    .map((s) => new Bun.Glob(s.replace(/\/+$/, "")));
  const dirs = new Set<string>();
  for (const file of files.keys()) {
    let dir = posix.dirname(file);
    while (dir !== ".") {
      if (patterns.some((glob) => glob.match(dir))) dirs.add(dir);
      const parent = posix.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  for (const dir of dirs) {
    const pkg = await manifest(`${dir}/package.json`).catch(() => undefined);
    if (!pkg || typeof pkg.name !== "string" || !pkg.name || pkg.name.includes("*")) continue;
    const exp = typeof pkg.exports === "string" ? pkg.exports : pkg.exports?.["."];
    const entry = [
      typeof exp === "object" ? exp?.import : exp,
      pkg.module,
      pkg.main,
      pkg.types,
      "src/index.ts",
      "index.ts",
      "index.js",
    ]
      .filter((v): v is string => typeof v === "string")
      .map((v) => posix.join(dir, v))
      .find((v) => files.has(v) && v.startsWith(`${dir}/`));
    if (entry) paths[pkg.name] = [`/repo/${entry}`];
  }
  return paths;
}
type State = {
  root: string | undefined;
  files: Map<string, string>;
  stamps: Map<string, string>;
  settings: string;
  program?: ts.Program;
  result: ReturnType<typeof analyze>;
};
let cache: State | undefined;
export async function readGraph(refresh = false) {
  const root = process.env.DEPENDENCY_ROOT;
  const prior = !refresh && cache?.root === root ? cache : undefined;
  const started = performance.now();
  let reused = 0;
  const scope = new FileScope(process.env.DEPENDENCY_ROOT, "DEPENDENCY_ROOT", types);
  const scan = await scope.walk("", 600, 10_000_000, 500_000);
  const files = new Map<string, string>();
  for (const name of scan.files) {
    const prev = prior?.files.get(name);
    if (prev !== undefined && prior?.stamps.get(name) === scan.stamps.get(name)) {
      files.set(name, prev);
      reused++;
      continue;
    }
    try {
      files.set(name, decode((await scope.read(name, 500_000)).bytes, "utf-8"));
    } catch {
      scan.partial = true;
      scan.skipped++;
    }
  }
  const config = new FileScope(process.env.DEPENDENCY_ROOT, "DEPENDENCY_ROOT", [".json"]);
  let raw: ts.CompilerOptions = {};
  try {
    const file = await config.read("tsconfig.json", 200_000);
    const { config: json } = ts.parseConfigFileTextToJson(
      "tsconfig.json",
      decode(file.bytes, "utf-8"),
    );
    raw = ts.convertCompilerOptionsFromJson(json.compilerOptions ?? {}, "/repo").options;
  } catch {}
  const aliases = await workspacePaths(config, files);
  if (Object.keys(aliases).length) raw.paths = { ...aliases, ...raw.paths };
  const settings = JSON.stringify(raw);
  const compatible =
    prior &&
    settings === prior.settings &&
    prior.files.size === files.size &&
    Array.from(files.keys()).every((n) => prior.files.has(n));
  const hit = !!compatible && reused === files.size;
  const state: { program?: ts.Program } = { program: compatible ? prior.program : undefined };
  const result = hit ? prior.result : analyze(files, raw, state);
  cache = { root, files, settings, stamps: scan.stamps, program: state.program, result };
  return {
    ...result,
    scope: {
      files: files.size,
      partial: scan.partial,
      skipped: scan.skipped,
      reused,
      cacheHit: hit,
      elapsedMs: Math.round(performance.now() - started),
    },
  };
}
export function analyze(
  files: Map<string, string>,
  raw: ts.CompilerOptions = {},
  state: { program?: ts.Program } = {},
) {
  // 编译器只看内存中已授权的文件，禁止访问外部 tsconfig、依赖源码或插件。
  const options: ts.CompilerOptions = {
    baseUrl: raw.baseUrl ?? (raw.paths ? "/repo" : undefined),
    paths: raw.paths,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
    noLib: true,
    types: [],
    noEmit: true,
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.Latest,
  };
  const key = (name: string) => (name.startsWith("/repo/") ? name.slice(6) : "");
  const read = (name: string) => files.get(key(name));
  const host: ts.CompilerHost = {
    getSourceFile: (name, version) => {
      const source = read(name);
      const previous = state.program?.getSourceFile(name);
      if (previous && previous.text === source) return previous;
      return source === undefined ? undefined : ts.createSourceFile(name, source, version, true);
    },
    getDefaultLibFileName: () => "lib.d.ts",
    writeFile: () => {},
    getCurrentDirectory: () => "/repo",
    getCanonicalFileName: (s) => s,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (name) => files.has(key(name)),
    readFile: read,
  };
  const program = ts.createProgram(
    [...files.keys()].map((n) => `/repo/${n}`),
    options,
    host,
    state.program,
  );
  state.program = program;
  const checker = program.getTypeChecker();
  const edges = new Map<string, Set<string>>();
  const unresolved = new Set<string>(),
    external = new Set<string>();
  const calls: {
    file: string;
    line: number;
    caller: string;
    callee: string;
    target?: string;
    targetLine?: number;
  }[] = [];
  let partial = false;
  for (const sf of program.getSourceFiles()) {
    const file = key(sf.fileName);
    if (!file) continue;
    const refs = new Set<string>();
    edges.set(file, refs);
    function visit(node: ts.Node, parent: string) {
      let owner = parent;
      if (ts.isFunctionLike(node)) {
        const name =
          node.name?.getText(sf) ??
          (ts.isVariableDeclaration(node.parent) ? node.parent.name.getText(sf) : undefined);
        if (name) owner = name;
      }
      const call = ts.isCallExpression(node);
      const imp =
        call &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          node.expression.getText(sf) === "require");
      const spec =
        ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
          ? node.moduleSpecifier
          : imp
            ? node.arguments[0]
            : undefined;
      if (spec && ts.isStringLiteral(spec)) {
        const module = ts.resolveModuleName(spec.text, sf.fileName, options, host).resolvedModule;
        if (module && files.has(key(module.resolvedFileName)))
          refs.add(key(module.resolvedFileName));
        else if (spec.text.startsWith(".")) unresolved.add(`${file} → ${spec.text}`);
        else external.add(spec.text);
      } else if (imp) partial = true;
      if (call && !imp) {
        if (calls.length >= 30000) partial = true;
        else {
          const expr = node.expression;
          const callee = ts.isPropertyAccessExpression(expr)
            ? expr.name.getText(sf)
            : ts.isIdentifier(expr)
              ? expr.text
              : "<expression>";
          const decl = checker.getResolvedSignature(node)?.declaration;
          const dest = decl?.getSourceFile();
          calls.push({
            file,
            line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
            caller: owner,
            callee,
            target: dest ? key(dest.fileName) : undefined,
            targetLine:
              decl && dest
                ? dest.getLineAndCharacterOfPosition(decl.getStart(dest)).line + 1
                : undefined,
          });
        }
      }
      ts.forEachChild(node, (child) => visit(child, owner));
    }
    visit(sf, "<module>");
  }
  return {
    edges,
    calls,
    external: [...external],
    unresolved: [...unresolved],
    partial: partial || unresolved.size > 0,
  };
}

type Edges = Map<string, Set<string>>;
export function cycles(edges: Edges) {
  // Tarjan 强连通分量。同一分量内任意两个模块相互可达。
  const ids = new Map<string, number>(),
    low = new Map<string, number>(),
    stack: string[] = [],
    active = new Set<string>(),
    items: string[][] = [];
  function visit(v: string) {
    const n = ids.size;
    ids.set(v, n);
    low.set(v, n);
    stack.push(v);
    active.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!ids.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v) ?? n, low.get(w) ?? n));
      } else if (active.has(w)) low.set(v, Math.min(low.get(v) ?? n, ids.get(w) ?? n));
    }
    if (low.get(v) !== n) return;
    const group: string[] = [];
    while (stack.length) {
      const w = stack.pop();
      if (w === undefined) break;
      group.push(w);
      active.delete(w);
      if (w === v) break;
    }
    if (group.length > 1 || edges.get(v)?.has(v)) items.push(group.sort());
  }
  for (const file of edges.keys()) if (!ids.has(file)) visit(file);
  return items;
}
export function impact(edges: Edges, file: string) {
  const start = posix.normalize(file.replaceAll("\\", "/"));
  if (!edges.has(start)) throw new InputError("文件不在本次分析范围。");
  const queue = [{ file: start, distance: 0, via: "" }];
  const seen = new Set([start]);
  for (const item of queue) {
    for (const [from, deps] of edges)
      if (deps.has(item.file) && !seen.has(from)) {
        queue.push({ file: from, distance: item.distance + 1, via: item.file });
        seen.add(from);
      }
  }
  return queue.slice(1);
}
