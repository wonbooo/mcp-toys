(async () => {
  // React 迁移后 AI 配置在设置窗口的「模型服务」页签里，不在聊天面板。
  // 用法：CDP_PICK=settings bun scripts/cdp-eval.mjs --file scripts/cdp/06-settings.js
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const tab = [...document.querySelectorAll('button')].find((b) =>
    b.textContent.includes('模型服务'),
  );
  if (!tab)
    return JSON.stringify({
      error: 'no 模型服务 tab',
      body: document.body.textContent.slice(0, 200),
    });
  tab.click();
  await new Promise((resolve) => setTimeout(resolve, 400));
  const inputOf = (label) =>
    [...document.querySelectorAll('label')]
      .find((l) => l.textContent.includes(label))
      ?.querySelector('input');
  const statusLine =
    document.body.textContent
      .split('\n')
      .map((line) => line.trim())
      .find((line) => /^已保存 Key|^未保存|连接(成功|失败)|^已保存模型/.test(line)) ?? '';
  const status = await invoke('freellmapi_status');
  return JSON.stringify({
    base: inputOf('Base URL')?.value ?? null,
    model: inputOf('模型')?.value ?? null,
    keyPlaceholder: inputOf('API Key')?.placeholder ?? null,
    statusLine,
    sidecar: {
      running: status.running,
      ready: status.ready,
      port: status.port,
      key_set: status.key_set,
      error: status.error,
    },
  });
})();
