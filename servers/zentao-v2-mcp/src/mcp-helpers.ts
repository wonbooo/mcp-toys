import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ZentaoError } from "zentao-client";

export async function runTool(action: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const result = await action();
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    return {
      isError: true,
      content: [{ type: "text", text: formatError(error) }],
    };
  }
}

export function formatError(error: unknown): string {
  if (error instanceof ZentaoError) return `禅道请求失败：${error.message}`;
  if (error instanceof Error) return `内部错误：${error.message}`;
  return `内部错误：${String(error)}`;
}
