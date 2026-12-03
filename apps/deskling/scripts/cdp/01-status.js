(async () => {
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const status = await invoke('freellmapi_status');
  const settings = await invoke('ai_get_settings');
  const hasKey = await invoke('ai_has_key');
  const hit = document.getElementById('hit').getBoundingClientRect();
  return JSON.stringify({
    status,
    settings,
    hasKey,
    chatHidden: document.getElementById('chat').hidden,
    hit: { x: hit.x, y: hit.y, w: hit.width, h: hit.height },
  });
})();
