import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { FeishuClient } from "feishu-client";
import { Previews } from "mcp-toys-operations";
import { createWriteGate } from "./operations.ts";
import { registerApproval } from "./tools/approval.ts";
import { registerComments } from "./tools/comments.ts";
import { registerDocuments } from "./tools/documents.ts";
import { registerDrive } from "./tools/drive.ts";
import { registerMessages } from "./tools/messages.ts";
import { registerSchedule } from "./tools/schedule.ts";
import { registerTables } from "./tools/tables.ts";
import { registerWork } from "./work.ts";

export interface ServerOptions {
  enableWrite: boolean;
}

export function createServer(client: FeishuClient, options: ServerOptions): McpServer {
  const server = new McpServer({ name: "feishu", version: "0.1.0" });
  registerTools(server, client, options);
  return server;
}

function registerTools(server: McpServer, client: FeishuClient, options: ServerOptions): void {
  const previews = new Previews();
  const writeGate = createWriteGate(client, options, previews);
  registerWork(server, client, writeGate);
  registerMessages(server, client, writeGate, options, previews);
  registerDocuments(server, client, writeGate);
  registerTables(server, client, writeGate);
  registerSchedule(server, client, writeGate);
  registerDrive(server, client, writeGate);
  registerComments(server, client, writeGate);
  registerApproval(server, client);
}
