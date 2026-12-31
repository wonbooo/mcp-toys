(async () => {
  const send = document.getElementById('chat-send');
  const started = Date.now();
  while (send.textContent !== '发送' && Date.now() - started < 90000) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const status = await invoke('freellmapi_status');
  const hasKey = await invoke('ai_has_key');
  return JSON.stringify({
    elapsedMs: Date.now() - started,
    sendLabel: send.textContent,
    hasKey,
    sidecar: {
      running: status.running,
      ready: status.ready,
      keySet: status.key_set,
      error: status.error,
    },
    logTail: document.getElementById('chat-log').textContent.slice(-800),
  });
})();
