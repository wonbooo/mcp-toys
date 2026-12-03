// Probe the running FreeLLMAPI sidecar: read the unified key from its SQLite DB
// and exercise /v1/models + /v1/chat/completions. The key is never printed.
import { DatabaseSync } from 'node:sqlite';

const dbPath = process.argv[2];
const base = process.argv[3] ?? 'http://127.0.0.1:3001/v1';
if (!dbPath) {
  console.error('usage: node fla-probe.mjs <freeapi.db> [base]');
  process.exit(1);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const row = db.prepare("SELECT value FROM settings WHERE key = 'unified_api_key'").get();
const key = row?.value;
if (!key) {
  console.error('unified_api_key missing');
  process.exit(1);
}
console.log(`key: present (${key.length} chars)`);

const platforms = db.prepare('SELECT platform FROM api_keys ORDER BY platform').all();
console.log('keyless rows:', platforms.map((p) => p.platform).join(', '));

const started = Date.now();
const modelsResponse = await fetch(`${base}/models`, {
  headers: { authorization: `Bearer ${key}` },
});
const models = await modelsResponse.json().catch(() => null);
console.log(`models: HTTP ${modelsResponse.status}, ${models?.data?.length ?? 0} ids`);

const chatResponse = await fetch(`${base}/chat/completions`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  body: JSON.stringify({
    model: 'auto',
    messages: [{ role: 'user', content: '用一句话介绍你自己。' }],
    stream: false,
  }),
});
const text = await chatResponse.text();
console.log(`chat: HTTP ${chatResponse.status} in ${Date.now() - started}ms`);
try {
  const data = JSON.parse(text);
  const reply = data?.choices?.[0]?.message?.content ?? data;
  console.log('reply:', String(reply).slice(0, 240).replace(/\s+/g, ' '));
} catch {
  console.log('body:', text.slice(0, 240).replace(/\s+/g, ' '));
}
