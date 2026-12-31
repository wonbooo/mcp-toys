import { useEffect } from 'react';
import { formatStockPercent, formatStockPrice } from '../stocks/format';
import type { BubbleApi } from '../ui/contracts';
import { alertText, evaluateAlert, type useAlerts } from './alerts';
import { formatChange, formatPrice } from './biquote';
import { globalLive, stockLive } from './quotes';
import type { useMarketCenter } from './useMarketCenter';
export function usePriceAlerts(
  isPrimary: boolean,
  alerts: ReturnType<typeof useAlerts>,
  marketCenter: ReturnType<typeof useMarketCenter>,
  bubbleApi: BubbleApi,
  notify: (title: string, text: string) => void,
  speakReminder: (text: string) => void,
) {
  // 到价提醒：后台行情更新时检查规则；只在实时行情下判断，休市不误报。
  useEffect(() => {
    if (!isPrimary || alerts.rules.length === 0) return;
    const triggered = new Set<string>();
    const reset = new Set<string>();
    for (const rule of alerts.rules) {
      if (!rule.enabled) continue;
      if (rule.source === 'global') {
        const quote = marketCenter.globalQuotes[rule.symbol];
        if (!quote || !globalLive(quote)) continue;
        const met = evaluateAlert(rule, quote.mid, quote.dayDiffPercent);
        if (met && !rule.triggered) {
          triggered.add(rule.id);
          const message = `${rule.name} ${rule.symbol} 现价 ${formatPrice(quote.mid)}（${formatChange(
            quote.dayDiffPercent,
          )}），提醒：${alertText(rule)}`;
          bubbleApi.show(message, 6000);
          notify('到价提醒', message);
          speakReminder(message);
        } else if (!met && rule.triggered) {
          reset.add(rule.id);
        }
        continue;
      }
      const quote = marketCenter.stockQuotes[rule.symbol];
      if (!quote) continue;
      if (!stockLive(quote)) continue;
      const met = evaluateAlert(rule, quote.price, quote.changePercent);
      if (met && !rule.triggered) {
        triggered.add(rule.id);
        const message = `${rule.name} ${rule.symbol} 现价 ${formatStockPrice(
          quote.price,
        )}（${formatStockPercent(quote.changePercent)}），提醒：${alertText(rule)}`;
        bubbleApi.show(message, 6000);
        notify('到价提醒', message);
        speakReminder(message);
      } else if (!met && rule.triggered) {
        reset.add(rule.id);
      }
    }
    if (triggered.size > 0 || reset.size > 0) {
      alerts.updateTriggered(triggered, reset);
    }
  }, [
    isPrimary,
    alerts.rules,
    alerts.updateTriggered,
    marketCenter.globalQuotes,
    marketCenter.stockQuotes,
    bubbleApi,
    notify,
    speakReminder,
  ]);
}
