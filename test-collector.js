// Run with: node test-collector.js   (keep the server running in another terminal)
const readline = require('readline/promises');
const BASE = 'http://localhost:3000/api';

async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  console.log(`\n${method} ${path} -> ${res.status}`);
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  console.log(data.token ? 'Logged in' : data);
  return { ok: res.ok, data };
}

(async () => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const username = await rl.question('Local body username: ');
  const password = await rl.question('Local body password: ');
  rl.close();

  const login = await call('POST', '/login', { username, password, role: 'Local Body' });
  if (!login.ok) return;
  const token = login.data.token;

  await call('POST', '/localbody/collectors', {
    username: 'collector1', password: 'test1234',
    worker_name: 'Test Collector', phone: '9999999999',
  }, token);

  await call('GET', '/localbody/collectors', undefined, token);
})().catch((e) => console.log('Could not reach the server. Is it running?', e.cause?.code || e.message));