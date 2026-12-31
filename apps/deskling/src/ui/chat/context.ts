import type { AppSettings } from '../../settings/types';
export const contextLabels = {
  shareTodos: '待办与待办工具',
  shareWeather: '位置与天气',
  shareMarket: '自选与行情',
  shareForeground: '前台应用',
  shareHistory: '对话历史',
  shareSystem: '系统资源',
} as const;
export function planContext(s: AppSettings, only: boolean) {
  const c = s.chat;
  const allowedTools =
    only || !c.tools
      ? []
      : [
          'get_time',
          'play_animation',
          ...(c.shareWeather ? ['get_weather'] : []),
          ...(c.shareTodos ? ['list_todos', 'add_todo', 'complete_todo'] : []),
          ...(c.shareMarket ? ['get_market_quote'] : []),
          ...(c.shareSystem ? ['get_system_stats'] : []),
        ];
  const memoryRounds = !only && c.shareHistory ? s.behavior.memoryRounds : 0;
  return {
    allowedTools,
    memoryRounds,
    historyImages: memoryRounds > 0 && c.historyImages,
    maxHistoryImages: memoryRounds > 0 && c.historyImages ? c.maxHistoryImages : 0,
    toolsEnabled: allowedTools.length > 0,
    memories: !only && s.behavior.longTermMemory,
    todos: !only && c.shareTodos,
    weather: !only && c.shareWeather,
    market: !only && c.shareMarket,
    foreground: !only && c.shareForeground && s.pet.foreground.enabled,
  };
}
export function memoryCandidate(text: string, tags: string[]) {
  const t = text.trim();
  if (/不要|别记|不用|不想|忘掉|什么意思|[“”「」"'？?]/.test(t)) return '';
  return (
    t.match(/^(?:请)?(?:帮我)?(?:记住|记一下|别忘了)[，,:：\s]*(.+)$/)?.[1] ??
    tags[0] ??
    ''
  ).slice(0, 200);
}
