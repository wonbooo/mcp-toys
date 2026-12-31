import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
export async function call(
  client: Client,
  req: { name: string; arguments?: Record<string, unknown> },
) {
  if (req.arguments?.confirm === true) {
    const first = await client.callTool({
      ...req,
      arguments: { ...req.arguments, confirm: false },
    });
    if (first.isError) return first;
    return client.callTool({
      ...req,
      arguments: {
        ...req.arguments,
        previewId: (first.structuredContent as Record<string, unknown>)?.previewId,
      },
    });
  }
  return client.callTool(req);
}
