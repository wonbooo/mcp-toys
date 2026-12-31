(async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const log = document.getElementById('chat-log').textContent;
  const status = await invoke('freellmapi_status');
  const hasKey = await invoke('ai_has_key');
  return JSON.stringify({
    sendLabel: document.getElementById('chat-send').textContent,
    hasKey,
    sidecar: {
      running: status.running,
      ready: status.ready,
      keySet: status.key_set,
      error: status.error,
    },
    logTail: log.slice(-700),
  });
})();
