import { expect, test } from 'bun:test';
import { parseJsonc } from './config';
import { collidePets } from './engine/collision';
import { combine, commitBackup, parseBackup, previousKey } from './market/backup';
import type { MarketQuote } from './market/biquote';
import { toCny } from './market/portfolio';
import { POSITIONS_STORAGE_KEY } from './market/positions';
import { globalLive, instrumentCurrency, stockLive } from './market/quotes';
import { WATCHLIST_STORAGE_KEY } from './market/watchlist';
import { rebase } from './settings/draft';
import { DEFAULT_SETTINGS } from './settings/types';
import type { StockQuote } from './stocks/tencent';
import type { Todo } from './types';
import { memoryCandidate, planContext } from './ui/chat/context';
import { nextReminderAt, parseDue, pickReminder, recordDelivery } from './ui/panel/todo-policy';

test('JSONC 保留字符串里的逗号和注释记号', () => {
  expect(parseJsonc('{"s":"abc,]//", "v":["a,}",],/*ok*/}')).toEqual({ s: 'abc,]//', v: ['a,}'] });
});
test('完全重叠的两个宠物沿相反方向分离', () => {
  const a = { x: 0, y: 0, w: 460, h: 259, vx: 0, vy: 0, id: 'pet' },
    b = { ...a, id: 'pet-2' };
  expect(collidePets(a, b, 0.8)?.pushY).toBe(-Number(collidePets(b, a, 0.8)?.pushY));
});
test('跨窗口偏好更新保留本地字号和远程朗读状态', () => {
  const base = DEFAULT_SETTINGS;
  const result = rebase(
    base,
    { ...base, appearance: { ...base.appearance, fontScale: 1.5 } },
    { ...base, voice: { ...base.voice, speakChat: false } },
  );
  expect(result.appearance.fontScale).toBe(1.5);
  expect(result.voice.speakChat).toBe(false);
});
test('仅发本条清除历史、数据、工具与历史图片预算', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    behavior: { ...DEFAULT_SETTINGS.behavior, longTermMemory: true },
    chat: { ...DEFAULT_SETTINGS.chat, tools: true, shareTodos: true, shareWeather: true },
  };
  expect(planContext(settings, true)).toEqual({
    allowedTools: [],
    memoryRounds: 0,
    historyImages: false,
    maxHistoryImages: 0,
    toolsEnabled: false,
    memories: false,
    todos: false,
    weather: false,
    market: false,
    foreground: false,
  });
  expect(planContext(settings, false).allowedTools).toContain('add_todo');
  expect(planContext(DEFAULT_SETTINGS, false).allowedTools).not.toContain('list_todos');
});
test('记忆候选排除否定句、疑问和引用', () => {
  for (const s of ['不要记住我', '记住是什么意思', '他说“记住这句话”', '不用记住'])
    expect(memoryCandidate(s, ['模型建议'])).toBe('');
  expect(memoryCandidate('请记住我喜欢咖啡', [])).toBe('我喜欢咖啡');
});
const minute = 60000;
const todo: Todo = {
  id: '1',
  text: '开会',
  createdAt: 0,
  updatedAt: 0,
  done: false,
  dueAt: 10 * minute,
  completedAt: null,
  lastRemindedAt: null,
};
test('同一排期去重，提前、准点、稍后和逾期分别保留投递记录', () => {
  const pre = recordDelivery({ ...todo, aheadMinutes: 5 }, 5 * minute);
  expect(recordDelivery(pre, 5 * minute)).toBe(pre);
  const onTime = recordDelivery(pre, 10 * minute);
  const snoozed = recordDelivery({ ...onTime, snoozeUntil: 20 * minute }, 20 * minute);
  const late = recordDelivery({ ...snoozed, repeatMinutes: 10 }, 30 * minute);
  expect(late.reminders?.map((r) => r.kind)).toEqual(['ahead', 'deadline', 'snooze', 'overdue']);
  const reset = recordDelivery({ ...late, scheduleVersion: 1, lastRemindedAt: null }, 10 * minute);
  expect(reset.reminders?.at(-1)?.version).toBe(1);
});
for (const n of [10, 15, 30])
  test(`准时提醒 ${n} 分钟`, () => {
    const t = { ...todo, dueAt: n * minute };
    expect(pickReminder([t], t.dueAt - 1)).toBeNull();
    expect(nextReminderAt({ ...t, lastRemindedAt: t.dueAt - 5 * minute }, t.dueAt)).toBe(t.dueAt);
    expect(pickReminder([t], t.dueAt)?.todo.id).toBe('1');
    expect(pickReminder([{ ...t, lastRemindedAt: t.dueAt }], t.dueAt)).toBeNull();
  });
test('提前提醒、稍后、完成、休眠和改期各自排期', () => {
  expect(nextReminderAt({ ...todo, aheadMinutes: 5 }, 0)).toBe(5 * minute);
  expect(nextReminderAt({ ...todo, snoozeUntil: 20 * minute }, 11 * minute)).toBe(20 * minute);
  expect(nextReminderAt({ ...todo, done: true }, 11 * minute)).toBeNull();
  expect(pickReminder([todo], 100 * minute)?.todo.id).toBe('1');
  expect(nextReminderAt({ ...todo, dueAt: 10000 * minute }, 5000 * minute)).toBe(10000 * minute);
  expect(parseDue('明天上午9点开会', new Date(2026, 11, 31, 20))?.dueAt).toBe(
    new Date(2027, 0, 1, 9).getTime(),
  );
});
const raw = {
  version: 1,
  global: ['XAUUSD'],
  stocks: [],
  positions: [
    {
      id: 'p',
      name: '黄金',
      source: 'global',
      symbol: 'XAUUSD',
      quantity: 1,
      cost: 20,
      currency: 'USD',
    },
  ],
  alerts: [],
  aktools: 'http://localhost:8080',
};
test('无效或不完整的备份不能进入写入流程', () => {
  for (const bad of [
    {},
    { ...raw, version: 9 },
    { ...raw, alerts: [{}] },
    { ...raw, positions: [{}] },
    { ...raw, stocks: [null] },
    { ...raw, aktools: 'file:///foo' },
  ])
    expect(() => parseBackup(JSON.stringify(bad))).toThrow();
});
test('合并保留持仓，模拟写入失败可恢复原记录', () => {
  const before = parseBackup(JSON.stringify(raw)),
    incoming = parseBackup(JSON.stringify({ ...raw, positions: [], global: ['XAGUSD'] }));
  expect(combine(before, incoming, {}).positions).toEqual(before.positions);
  const after = combine(before, incoming, { global: 'replace', positions: 'replace' });
  const data = new Map([
    [WATCHLIST_STORAGE_KEY, JSON.stringify(raw.global)],
    [POSITIONS_STORAGE_KEY, JSON.stringify(raw.positions)],
  ]);
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, v: string) => {
      if (key === POSITIONS_STORAGE_KEY) throw new Error('quota');
      data.set(key, v);
    },
    removeItem: (key: string) => data.delete(key),
  };
  expect(() => commitBackup(before, after, storage)).toThrow('quota');
  expect(data.get(WATCHLIST_STORAGE_KEY)).toBe(JSON.stringify(raw.global));
  expect(data.has(previousKey)).toBe(true);
});
test('失效报价、无汇率和非美元交易对不混入实时价格', () => {
  const now = new Date('2026-12-01T15:00:00Z');
  const us = { market: 'US', date: '2026-12-01', time: '10:00:00', price: 2 } as StockQuote;
  expect(stockLive(us, now)).toBe(true);
  expect(stockLive({ ...us, time: '09:35:00' }, now)).toBe(false);
  expect(
    globalLive(
      {
        marketState: 'open',
        mid: 2,
        stale: false,
        quoteAgeSeconds: 0,
        timestamp: now.toISOString(),
      } as MarketQuote,
      now.getTime() + 120000,
    ),
  ).toBe(false);
  expect(instrumentCurrency('USDJPY')).toBeNull();
  expect(toCny(0, 'HKD', 0, 0)).toBe(0);
  expect(toCny(100, 'USD', 0, 0)).toBeNull();
});

test('聊天输入法选词、迟到的历史和模型记忆标签', async () => {
  const proc = Bun.spawn([process.execPath, 'run', './scripts/check-chat.ts'], {
    cwd: `${import.meta.dir}/..`,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, error] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
  if (code) throw new Error(error);
  expect(code).toBe(0);
});
