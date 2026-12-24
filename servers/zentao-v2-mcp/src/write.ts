import { ZentaoError } from "zentao-client";

export function assertWriteEnabled(enableWrite: boolean): void {
  if (!enableWrite) {
    throw new ZentaoError("写操作未启用：请设置 ZENTAO_ENABLE_WRITE=1 后重启 MCP server。", {
      kind: "config",
    });
  }
}

export function dryRunOrExecute<T>(
  confirm: boolean | undefined,
  preview: Record<string, unknown>,
  execute: () => Promise<T>,
): Promise<T | ({ dryRun: true; hint: string } & Record<string, unknown>)> {
  if (confirm !== true) {
    return Promise.resolve({
      dryRun: true as const,
      ...preview,
      hint: "确认无误后传 confirm=true 执行",
    });
  }
  return execute();
}

export async function runWrite(
  enableWrite: boolean,
  confirm: boolean | undefined,
  preview: Record<string, unknown>,
  execute: () => Promise<unknown>,
) {
  const { runTool } = await import("./mcp-helpers.ts");
  return runTool(async () => {
    assertWriteEnabled(enableWrite);
    return dryRunOrExecute(confirm, preview, execute);
  });
}
