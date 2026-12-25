import assert from 'node:assert/strict';
const base = process.env.CALL_HTTP_URL ?? 'http://127.0.0.1:4006';
const token = process.env.ACCESS_TOKEN,
  group = process.env.GROUP_ID;
if (!token || !group) throw new Error('Set ACCESS_TOKEN and GROUP_ID from real Identity and Group');
const request = (path, method = 'POST', body = {}) =>
  fetch(base + path, {
    method,
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
  });
let id;
try {
  const start = await request(`/api/groups/${group}/calls`, 'POST', { video: false });
  assert.equal(start.status, 201, await start.clone().text());
  id = (await start.json()).callId;
  const joined = await request(`/api/calls/${id}/token`);
  assert.equal(joined.status, 200, await joined.clone().text());
  const body = await joined.json();
  assert.ok(body.token);
  assert.ok(body.serverUrl);
  assert.equal((await request(`/api/groups/${group}/calls`, 'GET')).status, 200);
  console.log('Call backend smoke passed; no media devices were connected.');
} finally {
  if (id) assert.equal((await request(`/api/calls/${id}/end`)).status, 204);
}
