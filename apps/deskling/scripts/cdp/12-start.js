(async () => {
  // 启动内置 FreeLLMAPI（纯 invoke，旧版 fla-toggle/fla-status 已移除）。
  const invoke = window.__TAURI_INTERNALS__.invoke;
  await invoke('freellmapi_start');
  await new Promise((resolve) => setTimeout(resolve, 3500));
  const status = await invoke('freellmapi_status');
  return JSON.stringify({
    running: status.running,
    ready: status.ready,
    keySet: status.key_set,
    error: status.error,
  });
})();
