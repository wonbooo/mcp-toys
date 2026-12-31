import { realpath } from "node:fs/promises";
import { connect } from "node:net";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { configured, paging, required, server, short, tool } from "mcp-toys-kit";
import { decode, FileScope } from "mcp-toys-local";
import { InputError, pageOf } from "mcp-toys-operations";
import { z } from "zod";

function config() {
  const env = configured("DEV_SERVICES");
  if (Object.keys(env).length > 20) throw new InputError("最多配置 20 个本机服务。");
  return Object.entries(env).map(([name, raw]) => {
    const url = new URL(raw);
    if (
      !["http:", "https:", "tcp:"].includes(url.protocol) ||
      url.hostname !== "127.0.0.1" ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      (url.protocol === "tcp:" && (!url.port || url.pathname))
    )
      throw new InputError("仅支持 127.0.0.1 上已配置的服务。");
    return { name, url, port: Number(url.port || (url.protocol === "http:" ? 80 : 443)) };
  });
}
export function portOpen(port: number) {
  return new Promise<boolean>((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    function finish(open: boolean) {
      socket.destroy();
      resolve(open);
    }
    socket.setTimeout(1500);
    socket
      .once("connect", () => finish(true))
      .once("error", () => finish(false))
      .once("timeout", () => finish(false));
  });
}
async function check(item: ReturnType<typeof config>[number]) {
  const { name, url, port } = item;
  const listening = await portOpen(port);
  if (!listening || url.protocol === "tcp:") return { name, port, listening };
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2500) });
    await res.body?.cancel();
    return { name, port, listening, status: res.status, healthy: res.ok };
  } catch {
    return { name, port, listening, healthy: false };
  }
}
async function dependencies(directory: string) {
  const key = "DEV_ROOT";
  const scope = new FileScope(process.env[key], key, [".json"]);
  const manifest = [directory, "package.json"].filter(Boolean).join("/");
  const data = JSON.parse(decode((await scope.read(manifest, 1_000_000)).bytes, "utf-8"));
  const root = await realpath(required(key));
  const deps = { ...data.dependencies, ...data.devDependencies };
  const entries = Object.entries(deps);
  if (entries.length > 1000) throw new InputError("项目依赖过多，请选择子包。");
  const items = [];
  for (const [name, rule] of entries) {
    if (!/^(?:@[\w-]+\/)?[\w-][\w.-]*$/.test(name) || typeof rule !== "string") continue;
    const declared = /^(?:workspace:)?[~^*<>=v\d.|x -]+$/.test(rule) ? rule : "自定义来源";
    let installed: string | undefined;
    for (const dir of new Set([resolve(root, directory), root])) {
      try {
        const file = await realpath(join(dir, "node_modules", name, "package.json"));
        const sub = relative(root, file);
        if (!sub || isAbsolute(sub) || sub === ".." || sub.startsWith(`..${sep}`)) continue;
        // Bun 的链接指向根目录内的 node_modules/.bun，普通文件入口不开放隐藏目录。
        const installedManifest = Bun.file(file);
        if (installedManifest.size > 1_000_000) continue;
        const item = await installedManifest.json();
        if (
          typeof item.version === "string" &&
          /^\d+\.\d+\.\d+([+-][\w.-]+)?$/.test(item.version)
        ) {
          installed = item.version;
          break;
        }
      } catch {}
    }
    let matches: boolean | null = null;
    if (installed && declared !== "自定义来源")
      try {
        matches = Bun.semver.satisfies(installed, declared.replace(/^workspace:/, ""));
      } catch {}
    items.push({ name, declared, installed: installed ?? null, matches });
  }
  return { manifest, packageManager: data.packageManager, items };
}
export function createServer() {
  const mcp = server("local-dev-status-mcp");
  tool(mcp, "dev_runtime", "查看本进程的平台、架构、Bun 版本和仓库要求。", {}, () => ({
    platform: process.platform,
    arch: process.arch,
    bun: Bun.version,
    expected: "1.4.2",
    matches: Bun.version === "1.4.2",
  }));
  tool(
    mcp,
    "dev_services",
    "检查预设本机服务的监听状态和 HTTP 健康响应。",
    { name: short.optional() },
    async (a) => {
      const items = config().filter((i) => !a.name || a.name === i.name);
      if (!items.length && a.name) throw new InputError("本机服务别名不存在。");
      if (!items.length) return { items: [], hint: "请先用 DEV_SERVICES 配置本机服务。" };
      return { items: await Promise.all(items.map(check)) };
    },
  );
  tool(mcp, "dev_ports", "只检查配置里的 TCP 端口是否接受本机连接。", {}, async () => {
    const ports = new Set(config().map((s) => s.port));
    return {
      items: await Promise.all(
        [...ports].map(async (port) => ({ port, listening: await portOpen(port) })),
      ),
    };
  });
  tool(
    mcp,
    "dev_dependencies",
    "核对 package.json 与授权目录内安装的直接依赖。",
    { directory: z.string().max(300).default(""), ...paging },
    async (a) => {
      const { items, ...meta } = await dependencies(a.directory);
      return {
        ...meta,
        notResolved: items.filter((i) => !i.installed).length,
        mismatched: items.filter((i) => i.matches === false).length,
        ...pageOf(items, a.page, a.limit),
      };
    },
  );
  return mcp;
}
