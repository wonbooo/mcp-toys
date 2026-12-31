import type { StockEntry } from '../stocks/model';
import { entryFromInput } from '../stocks/model';
import { marketSession, todayInMarket } from '../stocks/session';
import { fetchStockQuotes, MARKET_CLOCK_SYMBOL, type StockQuote } from '../stocks/tencent';
import { readAlerts } from './alerts';
import { fetchQuotes, type MarketQuote } from './biquote';
import { readPositions } from './positions';

export function subscriptions(global: string[], stocks: StockEntry[]) {
  const symbols = new Set(global);
  const entries = new Map(stocks.map((s) => [s.symbol, s]));
  for (const item of [...readPositions(), ...readAlerts().filter((r) => r.enabled)]) {
    if (item.source === 'global') symbols.add(item.symbol);
    else if (!entries.has(item.symbol)) {
      const entry = entryFromInput(item.symbol);
      if (entry) entries.set(entry.symbol, entry);
    }
  }
  return { global: [...symbols], stocks: [...entries.values()] };
}
export function globalLive(q: MarketQuote, now = Date.now()) {
  const stamp = Date.parse(q.timestamp);
  return (
    q.mid > 0 &&
    q.marketState === 'open' &&
    !q.stale &&
    q.quoteAgeSeconds <= 90 &&
    Number.isFinite(stamp) &&
    Math.abs(now - stamp) <= 90000
  );
}
export function stockLive(q: StockQuote, now = new Date()) {
  if (q.price <= 0 || !marketSession(q.market, now).open || todayInMarket(q.market, now) !== q.date)
    return false;
  const local = new Intl.DateTimeFormat('en-GB', {
    timeZone: q.market === 'US' ? 'America/New_York' : 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  const seconds = (text: string) => text.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
  return /^\d{2}:\d{2}:\d{2}$/.test(q.time) && Math.abs(seconds(local) - seconds(q.time)) <= 120;
}
export function instrumentCurrency(symbol: string) {
  if (
    /^(?:XAU|XAG|XPT|XPD|XCU|BTC|ETH|SOL|BNB)USD$/.test(symbol) ||
    ['AAPL', 'TSLA', 'NVDA'].includes(symbol)
  )
    return 'USD' as const;
  return null;
}
function shared<T, Q>(
  key: (item: T) => string,
  fetcher: (items: readonly T[], signal?: AbortSignal) => Promise<Record<string, Q>>,
  clockSymbol?: string,
) {
  const pending = new Map<string, Promise<Record<string, Q>>>();
  const cache = new Map<string, { at: number; quote: Q }>();
  return async (items: readonly T[]) => {
    const now = Date.now(),
      result: Record<string, Q> = {},
      jobs = new Set<Promise<Record<string, Q>>>(),
      missing: T[] = [];
    for (const item of items) {
      const symbol = key(item),
        last = cache.get(symbol),
        existing = pending.get(symbol);
      if (last && now - last.at < 4500) result[symbol] = last.quote;
      else if (existing) jobs.add(existing);
      else missing.push(item);
    }
    for (let i = 0; i < missing.length; i += 12) {
      const batch = missing.slice(i, i + 12);
      const job = fetcher(batch, AbortSignal.timeout(12000))
        .then((rows) => {
          for (const [k, quote] of Object.entries(rows)) cache.set(k, { quote, at: Date.now() });
          for (const [k, v] of cache) if (Date.now() - v.at > 60000) cache.delete(k);
          return rows;
        })
        .finally(() => {
          for (const item of batch) pending.delete(key(item));
        });
      jobs.add(job);
      for (const item of batch) pending.set(key(item), job);
    }
    const chunks = await Promise.all([...jobs]);
    for (const item of items) {
      const symbol = key(item);
      for (const chunk of chunks) if (chunk[symbol]) result[symbol] = chunk[symbol];
    }
    if (clockSymbol && items.length) {
      const clock = cache.get(clockSymbol);
      if (clock && Date.now() - clock.at < 4500) result[clockSymbol] = clock.quote;
    }
    return result;
  };
}
export const globalQuotes = shared<string, MarketQuote>((s) => s, fetchQuotes);
export const stockQuotes = shared<StockEntry, StockQuote>(
  (s) => s.symbol,
  fetchStockQuotes,
  MARKET_CLOCK_SYMBOL,
);
