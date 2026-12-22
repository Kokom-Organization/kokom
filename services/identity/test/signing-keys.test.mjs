import assert from 'node:assert/strict';
import { createPublicKey } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { credentials, loadPackageDefinition, status } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { createApp } from '../src/app.ts';
import { startGrpcServer } from '../src/grpc/server.ts';
import { loadPublicKeys } from '../src/services/signing-keys.service.ts';

test('startup reuses one signing key and HTTP and gRPC publish the same public key', async (t) => {
  const keyDir = await mkdtemp(join(tmpdir(), 'kokom-identity-'));
  t.after(() => rm(keyDir, { recursive: true, force: true }));
  const [publicKeys, concurrent] = await Promise.all([
    loadPublicKeys(keyDir),
    loadPublicKeys(keyDir),
  ]);
  assert.deepEqual(concurrent, publicKeys);
  assert.deepEqual(await loadPublicKeys(keyDir), publicKeys);
  if (process.platform !== 'win32') {
    assert.equal((await stat(join(keyDir, 'identity-private.pem'))).mode & 0o777, 0o600);
  }

  const server = createApp(publicKeys.jwks).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${server.address().port}/.well-known/jwks.json`);
  assert.equal(response.status, 200);
  const { keys } = await response.json();
  assert.equal(keys.length, 1);
  assert.deepEqual(Object.keys(keys[0]).sort(), ['alg', 'e', 'kid', 'kty', 'n', 'use']);
  assert.equal(keys[0].alg, 'RS256');
  assert.equal(keys[0].kty, 'RSA');
  assert.ok(keys[0].kid);

  const grpc = await startGrpcServer(0, publicKeys.keys);
  t.after(() => grpc.close());
  const path = fileURLToPath(new URL('../../../proto/identity/v1/identity.proto', import.meta.url));
  const { IdentityService } = loadPackageDefinition(loadSync(path)).kokom.identity.v1;
  const client = new IdentityService(`127.0.0.1:${grpc.port}`, credentials.createInsecure());
  t.after(() => client.close());
  const call = (method, request) =>
    new Promise((resolve, reject) => {
      client[method](request, { deadline: Date.now() + 2000 }, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });

  const { keys: rpcKeys } = await call('getPublicKeys', {});
  assert.equal(rpcKeys.length, 1);
  const [{ kid, alg, pem }] = rpcKeys;
  assert.equal(kid, keys[0].kid);
  assert.equal(alg, keys[0].alg);
  assert.match(pem, /^-----BEGIN PUBLIC KEY-----/);
  const { kty, n, e } = keys[0];
  assert.deepEqual(createPublicKey(pem).export({ format: 'jwk' }), { kty, n, e });
  await assert.rejects(call('getUser', {}), { code: status.UNIMPLEMENTED });
});

test('a corrupt private key fails startup instead of silently rotating it', async (t) => {
  const keyDir = await mkdtemp(join(tmpdir(), 'kokom-identity-'));
  t.after(() => rm(keyDir, { recursive: true, force: true }));
  await writeFile(join(keyDir, 'identity-private.pem'), 'invalid key');
  await assert.rejects(loadPublicKeys(keyDir));
});
