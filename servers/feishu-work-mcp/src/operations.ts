import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { type FeishuClient, FeishuError, toEpochMillis, toEpochSeconds } from "feishu-client";
import { type Confirmation, failureResult, Previews, successResult } from "mcp-toys-operations";
import { overwrite, verifyOverwrite } from "./overwrites";
import type { ServerOptions } from "./server.ts";
export function createWriteGate(
  client: FeishuClient,
  options: ServerOptions,
  previews = new Previews(),
) {
  return async function writeGate<T>(
    args: Confirmation,
    action: string,
    preview: unknown,
    run: (ctx: { expectedTarget?: string; revisionId?: number; operationId: string }) => Promise<T>,
    before?: unknown,
  ) {
    if (!options.enableWrite && !action.startsWith("download_"))
      throw new FeishuError("写操作未启用：设置 FEISHU_ENABLE_WRITE=1 后重启 MCP server。", {
        kind: "config",
      });
    const { confirm, previewId, ...params } = args as Confirmation & Record<string, unknown>;
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === "string" && !value.trim() && !["description", "comment"].includes(key))
        throw new Error(`${key} 不能为空`);
    }
    if (typeof params.timezone === "string")
      new Intl.DateTimeFormat("zh-CN", { timeZone: params.timezone });
    if (action === "upload_drive_file") {
      const file = Bun.file(String(params.filePath));
      if (!(await file.exists()) || file.size > 20 * 1024 * 1024)
        throw new Error("请选择不超过 20 MB 的本地文件");
      before = { bytes: file.size, modified: file.lastModified };
    }
    let expectedTarget: string | undefined;
    if (action.startsWith("download_")) {
      before = await client.drive.planDownload(
        String(params.outputPath),
        params.overwrite === true,
      );
      expectedTarget = JSON.stringify(before);
    }
    if (params.due !== undefined) toEpochMillis(params.due as string);
    let times: Record<string, number | string> | undefined;
    if (params.startTime !== undefined || params.endTime !== undefined) {
      const timezone = String(params.timezone ?? "Asia/Shanghai");
      const start = toEpochSeconds(params.startTime as string, undefined, timezone);
      const end = toEpochSeconds(params.endTime as string, undefined, timezone);
      if (end <= start) throw new Error("endTime 必须晚于 startTime。");
      times = {
        timezone,
        start,
        end,
        startUtc: new Date(start * 1000).toISOString(),
        endUtc: new Date(end * 1000).toISOString(),
      };
    }
    const actor = action.includes("message")
      ? "tenant"
      : /task|calendar|^event|_event$|^invite_attendees$/.test(action) && !action.includes("drive")
        ? "user"
        : await client.api.tokens.principal();
    const inspect = overwrite(client, action, params);
    const snapshot = await inspect?.();
    if (typeof before === "function") before = await before();
    const plan =
      action === "delete_doc_block"
        ? await client.docs.planDelete({
            document: String(params.document),
            blockId: String(params.blockId),
          })
        : undefined;
    const dry = previews.check({ confirm, previewId }, action, actor, params, {
      plan,
      before,
      times,
      snapshot,
    });
    if (dry)
      return {
        ...dry,
        action,
        preview,
        times,
        before: snapshot
          ? {
              checked: snapshot.checked,
              overwritten: snapshot.overwritten,
              changes: snapshot.changes.slice(0, 100),
              truncated: snapshot.changes.length > 100,
            }
          : (plan ?? before),
        unchecked: [
          "远端写权限与业务规则以执行结果为准",
          ...(inspect ? ["确认时会重读，远端未提供原子条件写，写后会再次核对。"] : []),
        ],
      };
    const result = await run({
      expectedTarget,
      revisionId: plan?.revisionId,
      operationId: previewId as string,
    });
    const verification = inspect ? await verifyOverwrite(inspect) : {};
    return typeof result === "object" && result !== null
      ? {
          ...result,
          ...verification,
          operationId: previewId,
          ...("attendeeError" in result && result.attendeeError
            ? { nextStep: "先检查已有参与人，再用 feishu_invite_attendees 补邀" }
            : {}),
        }
      : result;
  };
}
export type WriteGate = ReturnType<typeof createWriteGate>;
export async function runTool(action: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return successResult(await action());
  } catch (error) {
    return failureResult(formatError(error), error);
  }
}

function formatError(error: unknown): string {
  if (error instanceof FeishuError) {
    const parts = [`飞书请求失败：${error.message}`];
    if (error.code !== undefined) parts.push(`code=${error.code}`);
    if (error.logId) parts.push(`log_id=${error.logId}`);
    return parts.join("；");
  }
  if (error instanceof Error) return error.message;
  return `内部错误：${String(error)}`;
}
