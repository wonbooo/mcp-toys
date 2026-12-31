import { AKTOOLS_KEY, readAktoolsUrl } from '../stocks/aktools';
import { entryFromInput } from '../stocks/model';
import {
  normalizeStockWatchlist,
  readStockWatchlist,
  STOCK_WATCHLIST_STORAGE_KEY,
} from '../stocks/watchlist';
import { ALERTS_STORAGE_KEY, normalizeAlerts, readAlerts } from './alerts';
import { normalizePositions, POSITIONS_STORAGE_KEY, readPositions } from './positions';
import { normalizeWatchlist, readWatchlist, WATCHLIST_STORAGE_KEY } from './watchlist';

export const sections = {
  global: '全球自选',
  stocks: '股票自选',
  positions: '持仓',
  alerts: '提醒',
};
export type Section = keyof typeof sections;
export const parts = Object.keys(sections) as Section[];
const keys = {
  global: WATCHLIST_STORAGE_KEY,
  stocks: STOCK_WATCHLIST_STORAGE_KEY,
  positions: POSITIONS_STORAGE_KEY,
  alerts: ALERTS_STORAGE_KEY,
  aktools: AKTOOLS_KEY,
};
export const previousKey = 'deskling.market.previous';
export function snapshot() {
  return {
    version: 1,
    global: readWatchlist(),
    stocks: readStockWatchlist(),
    positions: readPositions(),
    alerts: readAlerts(),
    aktools: readAktoolsUrl(),
  };
}
export type Backup = ReturnType<typeof snapshot>;
export type Mode = 'merge' | 'keep' | 'replace';
export function parseBackup(text: string): Backup {
  if (text.length > 2_000_000) throw new Error('备份文件过大');
  const raw = JSON.parse(text);
  if (raw?.version !== 1) throw new Error('备份版本不支持，原数据未改动');
  for (const k of parts) {
    if (!Array.isArray(raw[k])) throw new Error(`缺少有效的${sections[k]}列表`);
    if (
      (k === 'alerts' || k === 'positions') &&
      raw[k].some(
        (r: Record<string, unknown>) =>
          typeof r?.id !== 'string' ||
          !r.id.trim() ||
          (k === 'alerts' &&
            ['enabled', 'triggered'].some(
              (key) => r[key] !== undefined && typeof r[key] !== 'boolean',
            )),
      )
    )
      throw new Error(`${sections[k]}存在无效记录`);
  }
  const aktools = raw.aktools ?? readAktoolsUrl();
  if (
    typeof aktools !== 'string' ||
    !/^https?:\/\//i.test(aktools) ||
    new URL(aktools).username ||
    new URL(aktools).search ||
    new URL(aktools).hash ||
    new URL(aktools).password
  )
    throw new Error('AKTools 地址无效');
  const next = {
    version: 1,
    global: normalizeWatchlist(raw.global),
    stocks: normalizeStockWatchlist(
      raw.stocks.map((s: unknown) => (typeof s === 'string' ? entryFromInput(s) : s)),
    ),
    positions: normalizePositions(raw.positions),
    alerts: normalizeAlerts(raw.alerts),
    aktools,
  };
  for (const k of parts)
    if (next[k].length !== raw[k].length)
      throw new Error(`${sections[k]}存在无效、重复或超限的记录，请检查备份`);
  return next;
}
type Item = Backup[Section][number];
function identity(x: Item) {
  return typeof x === 'string' ? x : 'id' in x ? x.id : x.symbol;
}
export function changes(prev: Item[], next: Item[]) {
  const old = new Map(prev.map((x) => [identity(x), JSON.stringify(x)])),
    incoming = new Set(next.map(identity));
  return {
    added: next.filter((x) => !old.has(identity(x))).length,
    removed: prev.filter((x) => !incoming.has(identity(x))).length,
    modified: next.filter((x) => old.has(identity(x)) && old.get(identity(x)) !== JSON.stringify(x))
      .length,
  };
}
export function combine(
  before: Backup,
  incoming: Backup,
  modes: Partial<Record<Section, Mode>>,
  address = false,
) {
  const merged = { ...before, aktools: address ? incoming.aktools : before.aktools };
  for (const k of parts) {
    if (modes[k] === 'keep') continue;
    const items = new Map<string, Item>();
    if (modes[k] !== 'replace') for (const item of before[k]) items.set(identity(item), item);
    for (const item of incoming[k]) items.set(identity(item), item);
    Object.assign(merged, { [k]: [...items.values()] });
  }
  return parseBackup(JSON.stringify(merged));
}
export function commitBackup(
  before: Backup,
  next: Backup,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage,
) {
  const checked = parseBackup(JSON.stringify(next));
  const updates = new Map<string, string>();
  for (const k of [...parts, 'aktools'] as const) {
    if (JSON.stringify(checked[k]) === JSON.stringify(before[k])) continue;
    const key = keys[k];
    const raw = storage.getItem(key);
    if (
      raw !== null &&
      (k === 'aktools'
        ? raw.replace(/\/+$/, '') !== before.aktools
        : JSON.stringify(JSON.parse(raw)) !== JSON.stringify(before[k]) &&
          JSON.stringify(parseBackup(JSON.stringify({ ...before, [k]: JSON.parse(raw) }))[k]) !==
            JSON.stringify(before[k]))
    )
      throw new Error('当前数据已改变或损坏，请重新预览');
    updates.set(key, k === 'aktools' ? checked.aktools : JSON.stringify(checked[k]));
  }
  if (!updates.size) return;
  const original = new Map([...updates.keys()].map((key) => [key, storage.getItem(key)]));
  storage.setItem(previousKey, JSON.stringify({ ...before, savedAt: Date.now() }));
  const applied: string[] = [];
  try {
    for (const [key, value] of updates) {
      storage.setItem(key, value);
      applied.push(key);
    }
  } catch (error) {
    for (const key of applied.reverse()) {
      const value = original.get(key);
      if (value == null) storage.removeItem(key);
      else storage.setItem(key, value);
    }
    throw error;
  }
  if (typeof window !== 'undefined')
    for (const kind of ['alerts', 'positions', 'watchlist', 'aktools'])
      window.dispatchEvent(new Event(`deskling:${kind}-changed`));
}
