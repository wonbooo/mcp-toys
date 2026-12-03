// Minimal CDP client: evaluate an expression in Deskling's WebView2 page.
// The page is plain DOM (no framework), so real UI paths can be driven from here.
// Usage: node cdp-eval.mjs "<expression>"  |  node cdp-eval.mjs --file step.js
import { readFile } from 'node:fs/promises';
import { pickPage } from './cdp-pick.mjs';

const arg = process.argv[2];
const expression = arg === '--file' ? await readFile(process.argv[3], 'utf8') : (arg ?? '1+1');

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

function send(method, params) {
  const id = ++seq;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

const response = await send('Runtime.evaluate', {
  expression,
  awaitPromise: true,
  returnByValue: true,
  userGesture: true,
});
ws.close();

if (response.result?.exceptionDetails) {
  console.error(JSON.stringify(response.result.exceptionDetails, null, 2));
  process.exit(1);
}
const value = response.result?.result?.value;
console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
