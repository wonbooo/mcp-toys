// Capture the WebView2 page itself (works even when the desktop is locked).
// Usage: node scripts/cdp-shot.mjs <out.png>
import { writeFile } from 'node:fs/promises';
import { pickPage } from './cdp-pick.mjs';

const out = process.argv[2] ?? 'cdp-shot.png';
const page = await pickPage(process.env.CDP_PICK ?? 'pet');
if (!page) {
  console.error('no page target');
  process.exit(1);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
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
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('Page.enable');
const response = await send('Page.captureScreenshot', {
  format: 'png',
  fromSurface: true,
  captureBeyondViewport: false,
});
const data = response.result?.data;
if (!data) {
  console.error('capture failed:', JSON.stringify(response));
  process.exit(1);
}
await writeFile(out, Buffer.from(data, 'base64'));
console.log('saved', out);
ws.close();
