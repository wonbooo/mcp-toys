(async () => {
  // 停止内置 FreeLLMAPI（纯 invoke，旧版 fla-toggle/fla-status 已移除）。
  const invoke = window.__TAURI_INTERNALS__.invoke;
  await invoke('freellmapi_stop');
  await new Promise((resolve) => setTimeout(resolve, 2500));
  const status = await invoke('freellmapi_status');
  return JSON.stringify({ running: status.running, ready: status.ready, error: status.error });
})();
