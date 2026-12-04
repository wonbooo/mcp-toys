import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ZentaoClient } from "zentao-client";
import { ZentaoDomain } from "./client/domain.ts";
import { loadConfig } from "./config.ts";
import { createServer } from "./server.ts";

async function main(): Promise<void> {
  const config = loadConfig();
  const api = new ZentaoClient(config);
  const domain = new ZentaoDomain(api);
  const server = createServer(domain, { enableWrite: config.enableWrite });

  await server.connect(new StdioServerTransport());
  console.error(`zentao-v2-mcp 已启动：${config.baseUrl}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`zentao-v2-mcp 启动失败：${message}`);
  process.exit(1);
});
