import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { FeishuClient } from "feishu-client";
import { loadConfig } from "./config.ts";
import { createServer } from "./server.ts";

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new FeishuClient(config);
  const server = createServer(client, { enableWrite: config.enableWrite });

  await server.connect(new StdioServerTransport());
  console.error(
    `feishu-work-mcp 已启动：${config.baseUrl}（tokenMode=${config.tokenMode}，write=${config.enableWrite}）`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`feishu-work-mcp 启动失败：${message}`);
  process.exit(1);
});
