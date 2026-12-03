(async () => {
  // 重启内置 FreeLLMAPI。旧版 fla-toggle/fla-status 在 React 迁移中移除，这里直接 invoke。
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const before = await invoke('freellmapi_status');
  await invoke('freellmapi_stop');
  await new Promise((resolve) => setTimeout(resolve, 2500));
  const stopped = await invoke('freellmapi_status');
  await invoke('freellmapi_start');
  await new Promise((resolve) => setTimeout(resolve, 7000));
  const restarted = await invoke('freellmapi_status');
  return JSON.stringify({
    before: { running: before.running, ready: before.ready },
    stopped: { running: stopped.running, ready: stopped.ready },
    restarted: {
      running: restarted.running,
      ready: restarted.ready,
      key_set: restarted.key_set,
      error: restarted.error,
    },
  });
})();
