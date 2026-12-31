import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  type CallToolResult,
  CallToolResultSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { failureResult } from "mcp-toys-operations";
import { type Config, type Profile, root, service } from "./catalog";
import type { Store } from "./store";
export type Args = Record<string, unknown>;
type Session = { client: Client; tools: Tool[]; revision: number; last: number; active: number };
const publicError = (s: string) => failureResult(s, undefined);
export class Runtime {
  private sessions = new Map<string, Promise<Session>>();
  constructor(readonly store: Store) {}
  private async start(p: Profile, c: Config, inspect = false) {
    const desc = service(c.id);
    const env = inspect
      ? { FEISHU_USER_TOKEN: "schema-only", ZENTAO_BASE_URL: "https://example.invalid" }
      : this.store.environment(p, c);
    const client = new Client({ name: "mcp-toys-center", version: "0.1.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--no-env-file", "run", join(root, "servers", desc.directory, "src/index.ts")],
      cwd: root,
      env,
      stderr: "ignore",
    });
    try {
      await client.connect(transport, { timeout: 15000 });
      const tools: Tool[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.listTools({ cursor }, { timeout: 10000 });
        tools.push(...page.tools);
        cursor = page.nextCursor;
      } while (cursor);
      return { client, tools, revision: c.revision, last: Date.now(), active: 0 };
    } catch (e) {
      await client.close();
      throw e;
    }
  }
  private key(p: Profile, id: string) {
    return JSON.stringify([p.project, p.environment, p.name, id]);
  }
  async session(p: Profile, c: Config) {
    const k = this.key(p, c.id);
    const prior = this.sessions.get(k);
    if (prior) {
      const s = await prior;
      if (s.revision === c.revision && Date.now() - s.last < 310000) {
        s.last = Date.now();
        return s;
      }
      await this.drop(p, c.id);
    }
    const promise = this.start(p, c);
    this.sessions.set(k, promise);
    try {
      const s = await promise;
      s.client.onclose = () => {
        if (this.sessions.get(k) === promise) this.sessions.delete(k);
      };
      return s;
    } catch (e) {
      this.sessions.delete(k);
      throw e;
    }
  }
  async drop(p: Profile, id: string) {
    const k = this.key(p, id),
      s = this.sessions.get(k);
    this.sessions.delete(k);
    if (s) await s.then((v) => v.client.close()).catch(() => {});
  }
  async sweep(all = false) {
    for (const [key, pending] of this.sessions) {
      const s = await pending.catch(() => undefined);
      if (s && (all || (!s.active && Date.now() - s.last > 310000))) {
        this.sessions.delete(key);
        await s.client.close();
      }
    }
  }
  async inspect(p: Profile, id: string, configured = false) {
    const c = this.store.get(p, id);
    const start = Date.now();
    const session = await (configured ? this.session(p, c) : this.start(p, c, true));
    try {
      await session.client.ping({ timeout: 4000 });
      return {
        tools: session.tools,
        version: session.client.getServerVersion(),
        elapsed: Date.now() - start,
        configured,
      };
    } finally {
      if (!configured) await session.client.close();
    }
  }
  async call(
    p: Profile,
    id: string,
    name: string,
    args: Args,
    revision: number,
    signal?: AbortSignal,
    readOnly = false,
  ): Promise<CallToolResult> {
    const c = this.store.get(p, id);
    const start = Date.now();
    let mode = "read",
      status = "failed",
      operation = "",
      trace = "",
      known = false;
    try {
      if (c.revision !== revision || !revision)
        return publicError("配置已变化或缺失，请刷新连接。");
      const s = await this.session(p, c);
      const t = s.tools.find((v) => v.name === name);
      if (!t) return publicError("未知工具。");
      known = true;
      const write = t.annotations?.readOnlyHint !== true;
      mode = write ? (args.confirm === true ? "execute" : "preview") : "read";
      if (write && (readOnly || !c.write || p.environment === "prod"))
        return publicError("此连接只读，无法执行写工具。");
      if (
        write &&
        (!Object.hasOwn(t.inputSchema.properties ?? {}, "confirm") ||
          !Object.hasOwn(t.inputSchema.properties ?? {}, "previewId"))
      )
        return publicError("写工具缺少预览确认参数。");
      if (write && args.confirm === true && !args.previewId) return publicError("执行前需要预览。");
      signal?.throwIfAborted();
      if (this.store.get(p, id).revision !== revision) return publicError("连接已更改。");
      s.active++;
      try {
        const params = write ? { ...args, confirm: args.confirm === true } : args;
        const result = (await s.client.callTool({ name, arguments: params }, CallToolResultSchema, {
          signal,
          timeout: 60000,
        })) as CallToolResult;
        const data = result.structuredContent ?? {};
        trace = String(data.traceId ?? "");
        operation = String(data.operationId ?? data.previewId ?? "");
        status = String(data.operationStatus ?? (result.isError ? "failed" : "success"));
        return result;
      } finally {
        s.active--;
        s.last = Date.now();
      }
    } catch {
      status = mode === "execute" ? "unknown" : signal?.aborted ? "cancelled" : "failed";
      if (status === "cancelled") {
        const result = publicError("调用已取消。");
        return {
          ...result,
          structuredContent: { ...result.structuredContent, operationStatus: "cancelled" },
        };
      }
      return status === "unknown"
        ? publicError("写入结果未知，请检查目标后再操作。")
        : publicError(
            signal?.aborted ? "调用已取消。" : "无法调用服务，请检查配置、凭据和访问范围。",
          );
    } finally {
      this.store.record(p, {
        service: service(id).id,
        tool: known ? name : "unavailable",
        duration: Date.now() - start,
        mode,
        status,
        trace,
        operation,
      });
    }
  }
}
