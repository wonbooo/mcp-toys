// List Deskling WebView2 targets and a snippet of each page, to tell pet/settings/history apart.
const port = process.env.CDP_PORT ?? '9222';
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
for (const target of targets.filter((t) => t.type === 'page')) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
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
    expression:
      "JSON.stringify({ href: location.href, title: document.title, hit: !!document.getElementById('hit'), text: (document.body?.innerText || '').replace(/\\s+/g,' ').slice(0,140), editor: !!document.getElementById('chat-text') })",
    returnByValue: true,
  });
  const value = response.result?.result?.value;
  console.log(target.id, target.url, value);
  ws.close();
}
