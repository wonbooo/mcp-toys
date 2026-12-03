// Drive the React chat with real CDP input (not synthetic DOM events).
import { readFile } from 'node:fs/promises';
import { pickPage } from '../cdp-pick.mjs';

const port = process.env.CDP_PORT ?? '9222';
const text = process.argv[2] ?? '你好呀！请用一句话介绍你自己。';
const page = await pickPage('pet');
if (!page) {
  console.error('no page');
  process.exit(1);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
let seq = 0;
const pending = new Map();
const events = [];
ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else if (message.method?.startsWith('Runtime.')) {
    events.push(message);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evalJs = async (expression, awaitPromise = false) => {
  const response = await send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
    userGesture: true,
  });
  return response.result?.result?.value;
};

await send('Runtime.enable');
// 面板可能关着或停在待办/天气页：先确保聊天页打开。
await evalJs(
  "(() => { if (document.getElementById('chat').hidden) window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true })); document.getElementById('tab-chat')?.click(); return 'ok'; })()",
);
await evalJs('new Promise((resolve) => setTimeout(resolve, 350))', true);
await evalJs("document.getElementById('chat').hidden ? 'chat closed' : 'chat open'");
await evalJs("document.getElementById('chat-text').focus()");
const inserted = await send('Input.insertText', { text });
if (inserted.error) console.log('insertText error:', JSON.stringify(inserted.error));
await evalJs('new Promise((resolve) => setTimeout(resolve, 300))', true);
console.log('value:', await evalJs("document.getElementById('chat-text').value"));
await evalJs("document.getElementById('chat-send').click()");
await evalJs('new Promise((resolve) => setTimeout(resolve, 1500))', true);
console.log(
  'after send:',
  await evalJs(
    "JSON.stringify({ sendLabel: document.getElementById('chat-send').textContent, logTail: document.getElementById('chat-log').innerText.slice(-300) })",
  ),
);

const errors = events
  .filter((event) => event.method === 'Runtime.exceptionThrown')
  .map(
    (event) =>
      event.params?.exceptionDetails?.exception?.description ??
      event.params?.exceptionDetails?.text,
  );
if (errors.length > 0) console.log('exceptions:', errors);
ws.close();
