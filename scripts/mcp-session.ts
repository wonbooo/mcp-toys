import { expect } from "bun:test";
import { join } from "node:path";
export const inputEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) =>
    /^(path|pathext|windir|systemroot|home|userprofile|temp|tmp|localappdata)$/i.test(k),
  ),
);

// 用独立进程验证 MCP 客户端真正看到的 stdio 入口。不给测试服务传入工作账号或环境文件。
export async function session(
  name: string,
  root: string,
  expected: number,
  run: (call: (tool: string, params?: object) => Promise<Record<string, unknown>>) => Promise<void>,
  env: Record<string, string> = {},
  writeTools: string[] = [],
) {
  const child = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      "run",
      join(import.meta.dir, "..", "servers", name, "src/index.ts"),
    ],
    {
      cwd: root,
      env: {
        ...inputEnv,
        ...env,
        SHEET_RECONCILE_ROOT: root,
        LOG_TRIAGE_ROOT: root,
        GIT_DELIVERY_ROOT: root,
      },
      stdout: "pipe",
      stdin: "pipe",
      stderr: "pipe",
    },
  );
  const timeout = setTimeout(() => child.kill(), 12000);
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let buffer = "",
    seq = 0;
  async function send(obj: object) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...obj })}\n`);
    await child.stdin.flush();
  }
  async function rpc(method: string, params: object) {
    const id = ++seq;
    await send({ method, params, id });
    while (!buffer.includes("\n")) {
      const next = await reader.read();
      if (next.done)
        throw new Error(
          `${name} 未返回 MCP 响应 ${(await new Response(child.stderr).text()).slice(0, 240)}`,
        );
      buffer += decoder.decode(next.value, { stream: true });
    }
    const end = buffer.indexOf("\n");
    const response = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    expect(response.id).toBe(id);
    if (response.error) throw new Error(JSON.stringify(response.error));
    return response.result;
  }
  try {
    const init = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "mcp-toys-test", version: "1" },
    });
    expect(init.serverInfo.name).toBe(name);
    await send({ method: "notifications/initialized" });
    const list = await rpc("tools/list", {});
    expect(list.tools).toHaveLength(expected);
    for (const tool of list.tools)
      expect(tool.annotations?.readOnlyHint).toBe(!writeTools.includes(tool.name));
    await run(async (tool, params = {}) => {
      const result = await rpc("tools/call", { name: tool, arguments: params });
      if (result.isError) throw new Error(JSON.stringify(result.content).slice(0, 300));
      expect(result.structuredContent.traceId).toBeString();
      return result.structuredContent;
    });
  } finally {
    clearTimeout(timeout);
    child.stdin.end();
    child.kill();
    await child.exited;
  }
}
