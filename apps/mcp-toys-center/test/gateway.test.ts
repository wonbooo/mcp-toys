import { expect, test } from "bun:test";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { root } from "../src/catalog";

test("导出入口只能调用开放的只读工具，直接指定写工具也会被拒绝", async () => {
  const client = new Client({ name: "review", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        cwd: join(root, "apps", "mcp-toys-center"),
        args: [
          "--no-env-file",
          "--eval",
          'import {gateway} from "./src/gateway";import {Store} from "./src/store";import {demo} from "./src/catalog";await gateway(new Store(":memory:"), JSON.stringify(demo),"deskling-control",1)',
        ],
        stderr: "ignore",
      }),
    );
    const tools = (await client.listTools()).tools;
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    const reply = await client.callTool({
      name: "deskling_add_todo",
      arguments: { text: "不应发送" },
    });
    expect(reply.isError).toBe(true);
  } finally {
    await client.close();
  }
}, 20000);
