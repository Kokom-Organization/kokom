import assert from 'node:assert/strict';

const base = (process.env.GATEWAY_URL ?? 'http://127.0.0.1:8080').replace(/\/$/, '');
const token = process.env.ACCESS_TOKEN;
const groupId = process.env.GROUP_ID;
async function read(path) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(10000),
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  assert.equal(
    response.status,
    200,
    `${path}: ${response.status} ${await response.clone().text()}`,
  );
  assert.ok(response.headers.get('x-request-id'), `${path}: missing request ID`);
  return response.json();
}
assert.deepEqual(await read('/health'), { status: 'ok', service: 'gateway' });
const jwks = await read('/.well-known/jwks.json');
assert.ok(Array.isArray(jwks.keys) && jwks.keys.length > 0, 'Identity must publish public keys');
if (token) {
  await read('/api/auth/me');
  await read('/api/groups');
}
if (groupId) {
  assert.ok(token, 'GROUP_ID checks require ACCESS_TOKEN for a current member');
  for (const resource of ['events', 'location', 'expenses', 'balances', 'calls']) {
    await read(`/api/groups/${encodeURIComponent(groupId)}/${resource}`);
  }
}
console.log(
  groupId
    ? 'Gateway read-only smoke passed across all six services.'
    : token
      ? 'Gateway, Identity and Group smoke passed. Set GROUP_ID to check the other services.'
      : 'Gateway and Identity JWKS smoke passed. Set ACCESS_TOKEN and GROUP_ID for all six services.',
);
