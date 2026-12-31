import { invoke } from '@tauri-apps/api/core';
import type { planContext } from './context';

type Plan = ReturnType<typeof planContext>;
type Scope = {
  history: { role: string; content: string }[];
  images: number;
  revision: string;
  settings: number;
  model: number;
};
export function describe(scope: Scope, system: string, plan: Plan, text: string, count: number) {
  return [
    `本条消息 · ${count} 张图片`,
    text,
    `历史 · ${scope.history.length} 条 · ${scope.images} 张图片`,
    ...scope.history.map((m) => `${m.role} · ${m.content}`),
    `可用工具 · ${plan.allowedTools.join('、') || '无'}`,
    '系统提示与附加信息',
    system,
  ].join('\n');
}
export async function previewRequest(
  pack: string,
  text: string,
  images: string[],
  request: { system: string; plan: Plan },
  updatedAt: number,
) {
  const scope = await invoke<Scope>('ai_context_preview', { pack, ...request.plan });
  if (scope.settings && scope.settings !== updatedAt) throw new Error('设置已变更，请重新打开聊天');
  return {
    ...request,
    pack,
    text,
    images: [...images],
    previewRevision: scope.revision,
    settingsRevision: scope.settings,
    modelRevision: scope.model,
    description: describe(scope, request.system, request.plan, text, images.length),
  };
}
export type Snapshot = Awaited<ReturnType<typeof previewRequest>>;
