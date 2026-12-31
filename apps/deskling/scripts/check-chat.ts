/** 这个进程单独运行，避免替换 React 与 Tauri 模块影响其它测试。 */
import { mock } from 'bun:test';
import assert from 'node:assert/strict';

Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), { __TAURI_INTERNALS__: {} }),
  document: { hasFocus: () => true },
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
});
const calls: string[] = [];
const effects: Array<() => void> = [];
const values: unknown[] = [];
let index = 0;
const history = Promise.withResolvers<unknown[]>(),
  chat = Promise.withResolvers<object>();
let reset: ((e: { payload: null }) => void) | undefined;
mock.module('@tauri-apps/api/event', () => ({
  listen: async (name: string, fn: (e: { payload: null }) => void) => {
    if (name === 'history-invalidated') reset = fn;
    return () => {};
  },
}));
const core = await import('@tauri-apps/api/core');
mock.module('@tauri-apps/api/core', () => ({
  ...core,
  Channel: class {},
  invoke: async (name: string) => {
    if (name !== 'debug_log') calls.push(name);
    if (name === 'ai_history') return history.promise;
    if (name === 'ai_chat') return chat.promise;
    if (name === 'memory_search') return [];
    return true;
  },
}));
const react = await import('react');
mock.module('react', () => ({
  ...react,
  useState: (v: unknown) => {
    const k = index++;
    values[k] = k === 1 ? '不要记住这件事' : typeof v === 'function' ? v() : v;
    return [
      values[k],
      (s: unknown) => {
        values[k] = typeof s === 'function' ? s(values[k]) : s;
      },
    ];
  },
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: (fn: () => void) => effects.push(fn),
  useRef: (v: unknown) => ({ current: v }),
}));
const { DEFAULT_SETTINGS } = await import('../src/settings/types');
mock.module('../src/voice/useStt', () => ({ useStt: () => ({ listening: false }) }));
mock.module('../src/ui/chat/memes', () => ({
  loadMemes: async () => [],
  memeUrl: () => '',
  parseMeme: (text: string) => ({ text }),
}));
const { DeskPanel } = await import('../src/ui/panel/DeskPanel');
const noop = () => {};
const panel = DeskPanel({
  open: true,
  config: { pack: 'lulu', name: 'Lulu', animations: { clicks: [] }, ai: { persona: 'test' } },
  settings: {
    ...DEFAULT_SETTINGS,
    behavior: { ...DEFAULT_SETTINGS.behavior, longTermMemory: true },
  },
  voice: { stop: noop, speak: noop },
  isDesktop: true,
  onWorkStatus: noop,
  onNotify: noop,
  playAction: noop,
  todos: { items: [] },
  environment: { facts: null },
} as unknown as Parameters<typeof DeskPanel>[0]);
for (const fn of effects) fn();
type Node = { props?: { id?: string; children?: Node | Node[]; onKeyDown?: (e: unknown) => void } };
function elements(tree?: Node | Node[]): Node[] {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(elements);
  return [tree, ...elements(tree.props?.children)];
}
const editor = elements(panel as Node).find((el) => el.props?.id === 'chat-text')?.props;
assert.ok(editor?.onKeyDown);
const key = (isComposing: boolean, shiftKey = false) => ({
  key: 'Enter',
  nativeEvent: { isComposing },
  shiftKey,
  preventDefault: noop,
});
const messages = () => (values[0] as { text: string }[]).map((m) => m.text);
editor.onKeyDown(key(true));
editor.onKeyDown(key(false, true));
await Bun.sleep(1);
assert.ok(!calls.includes('ai_chat'));
editor.onKeyDown(key(false));
await Bun.sleep(1);
assert.ok(calls.includes('ai_chat'));
history.resolve([{ id: 'old', role: 'user', content: '旧记录', ts: 1 }]);
await Bun.sleep(1);
assert.deepEqual(messages(), ['旧记录', '不要记住这件事', '…']);
chat.resolve({
  history: [{ id: 'u' }, { id: 'a' }],
  text: '明白了[记住:这件事]',
  cancelled: false,
});
await Bun.sleep(1);
assert.deepEqual(messages(), ['旧记录', '不要记住这件事', '明白了']);
assert.ok(!calls.includes('memory_add'));

assert.ok(reset);
reset({ payload: null });
assert.deepEqual(messages(), []);
