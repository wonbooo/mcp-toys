import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { profile, service } from "./catalog";
import { Runtime } from "./runtime";
import { Store } from "./store";
export async function gateway(store: Store, scope: string, id: string, revision: number) {
  const p = profile.parse(JSON.parse(scope));
  const c = store.get(p, service(id).id);
  if (c.revision !== revision || !revision) throw new Error("连接已更新，请重新导出");
  const runtime = new Runtime(store);
  const { tools } = await runtime.session(p, c);
  const server = new Server(
    { name: service(id).directory, version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.filter((t) => c.write || t.annotations?.readOnlyHint === true),
  }));
  server.setRequestHandler(CallToolRequestSchema, (r, ctx) =>
    runtime.call(p, id, r.params.name, r.params.arguments ?? {}, revision, ctx.signal),
  );
  server.onclose = () => {
    void runtime.sweep(true).finally(() => store.db.close());
  };
  await server.connect(new StdioServerTransport());
  process.stdin.once("end", () => void server.close());
}
if (import.meta.main)
  await gateway(new Store(), Bun.argv[2] ?? "", Bun.argv[3] ?? "", Number(Bun.argv[4])).catch(
    () => {
      console.error("连接无效或不可用，请在管理中心重新检查并导出。");
      process.exitCode = 1;
    },
  );
