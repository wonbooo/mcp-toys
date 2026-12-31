import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InputError, readResult } from "mcp-toys-operations";
import { z } from "zod";
import { Repository, repositories } from "./git.ts";

const ref = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[\p{L}\p{N}_@][\p{L}\p{N}_@./+-]*$/u);
const word = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine((value) => !/\p{Cc}/u.test(value), "不能包含控制字符");
const repo = word.optional().describe("配置的仓库别名，只有一个时可以省略");
const paging = {
  page: z.number().int().min(1).max(100000).default(1),
  limit: z.number().int().min(1).max(100).default(30),
};
const annotations = { readOnlyHint: true, openWorldHint: false };
export function createServer(config = repositories()) {
  const server = new McpServer({ name: "git-delivery-mcp", version: "0.1.0" });
  const open = (alias?: string) => Repository.open(config, alias);
  server.registerTool(
    "git_delivery_overview",
    {
      description:
        "查看已配置的 Git 仓库、当前分支、上游、领先落后及工作区修改数量。只读本地快照。",
      inputSchema: { repo },
      annotations,
    },
    (a) =>
      readResult(async () => {
        const names = a.repo ? [a.repo] : Object.keys(config);
        if (!names.length) throw new InputError("请设置 GIT_DELIVERY_ROOT 或 GIT_DELIVERY_REPOS。");
        if (names.length > 32) throw new InputError("配置超过 32 个仓库，请指定别名。");
        const items = [];
        for (const name of names) {
          try {
            items.push(await (await open(name)).overview());
          } catch (e) {
            items.push({
              repo: name,
              error: e instanceof InputError ? e.message : "请检查仓库根目录和本机 Git 版本。",
            });
          }
        }
        return {
          items,
          partial: items.some((v) => "error" in v),
          basis: "本地快照，未执行 fetch。",
        };
      }),
  );
  server.registerTool(
    "git_delivery_issue",
    {
      description:
        "按工单号找提交并逐个核对目标分支，可检查 cherry-pick 等价补丁。仅能证明本地代码历史。",
      inputSchema: {
        repo,
        ticket: z.string().regex(/^\d{1,20}$/),
        ref: ref.optional().describe("从哪个源分支找提交，省略时查询全部本地引用"),
        refs: z.array(ref).min(1).max(10),
        checkPatch: z.boolean().default(false),
        page: paging.page,
        limit: z.number().int().min(1).max(10).default(5),
      },
      annotations,
    },
    (a) => readResult(async () => (await open(a.repo)).issue(a)),
  );
  server.registerTool(
    "git_delivery_refs",
    {
      description: "按名称片段筛选本地分支、远端跟踪分支和标签，返回可直接使用的完整引用名。",
      inputSchema: { repo, filter: word.optional(), ...paging },
      annotations,
    },
    (a) => readResult(async () => (await open(a.repo)).references(a.filter ?? "", a.page, a.limit)),
  );
  server.registerTool(
    "git_delivery_history",
    {
      description:
        "用工单数字编号、原文关键词、作者或时间查询提交。默认搜索本地全部分支、跟踪分支和标签，排除合并。from/until 按提交者时间过滤，at 为作者时间。",
      inputSchema: {
        repo,
        ref: ref.optional(),
        ticket: z
          .string()
          .regex(/^\d{1,20}$/)
          .optional()
          .describe("完整数字编号，避免 123 命中 1234"),
        keyword: word.optional(),
        author: word.optional(),
        from: z.iso.datetime({ offset: true }).optional(),
        until: z.iso.datetime({ offset: true }).optional(),
        includeMerges: z.boolean().default(false),
        ...paging,
      },
      annotations,
    },
    (a) => readResult(async () => (await open(a.repo)).history(a)),
  );
  server.registerTool(
    "git_delivery_verify",
    {
      description:
        "核对指定提交是否在各目标分支的本地历史中，区分精确包含、等价补丁、没有包含及未知。不得据此认定已部署。",
      inputSchema: {
        repo,
        commits: z
          .array(z.string().regex(/^[0-9a-fA-F]{7,64}$/))
          .min(1)
          .max(10),
        refs: z.array(ref).min(1).max(10),
        checkPatch: z.boolean().default(false),
      },
      annotations,
    },
    (a) => readResult(async () => (await open(a.repo)).verify(a.commits, a.refs, a.checkPatch)),
  );
  server.registerTool(
    "git_delivery_compare",
    {
      description: "比较两个分支或标签的快照，返回领先落后数量、最新独有提交、文件和增删行数。",
      inputSchema: { repo, base: ref, head: ref, ...paging },
      annotations,
    },
    (a) => readResult(async () => (await open(a.repo)).compare(a.base, a.head, a.page, a.limit)),
  );
  return server;
}
