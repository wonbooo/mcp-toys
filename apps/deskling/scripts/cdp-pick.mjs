// Pick a Deskling WebView2 target by page kind (pet/settings/history).
// Each Code window runs the same frontend; labels aren't exposed in /json, so probe the DOM.

export async function pickPage(kind = 'pet') {
  const port = process.env.CDP_PORT ?? '9222';
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const pages = targets.filter((target) => target.type === 'page');
  if (pages.length === 0) return null;
  const wanted = process.env.CDP_PAGE_ID;
  if (wanted) return pages.find((page) => page.id === wanted) ?? null;
  const probe =
    {
      pet: '!!document.querySelector(\'[data-window="pet"] #hit\')',
      'pet-2': '!!document.querySelector(\'[data-window="pet-2"] #hit\')',
      'pet-3': '!!document.querySelector(\'[data-window="pet-3"] #hit\')',
      settings: "document.body?.innerText?.includes('Deskling 设置') === true",
      history:
        "document.body?.innerText?.includes('聊天记录') === true && !document.getElementById('hit')",
      setup: "document.body?.innerText?.includes('准备 Deskling') === true",
    }[kind] ?? 'true';

  for (const page of pages) {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    try {
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });
      let seq = 0;
      const pending = new Map();
      ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id && pending.has(message.id)) {
          pending.get(message.id)(message);
          pending.delete(message.id);
        }
      };
      const send = (method, params) =>
        new Promise((resolve) => {
          const id = ++seq;
          pending.set(id, resolve);
          ws.send(JSON.stringify({ id, method, params }));
        });
      const response = await send('Runtime.evaluate', {
        expression: probe,
        returnByValue: true,
      });
      if (response.result?.result?.value === true) return page;
    } catch {
      /* 页面正在加载或已关闭，试下一个 */
    } finally {
      ws.close();
    }
  }
  return pages[0];
}
