import assert from 'node:assert/strict';
import test from 'node:test';
import { serviceUrl } from '../src/service-url.ts';

test('production ignores development loopback endpoints and uses the shared app origin', () => {
  const origin = 'https://example.ngrok-free.dev';
  for (const value of [
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'http://127.0.0.2:4001',
    'http://[::1]:4002',
    'http://0.0.0.0:8080',
    'http://api.localhost:4001',
    '',
    undefined,
  ])
    assert.equal(serviceUrl(value, origin, true), origin);
  assert.equal(serviceUrl('https://api.example.com', origin, true), 'https://api.example.com');
  assert.equal(serviceUrl('invalid URL', origin, true), origin);
});

test('development keeps explicit direct-service overrides', () => {
  assert.equal(
    serviceUrl('http://127.0.0.1:28080', 'http://localhost:8080', false),
    'http://127.0.0.1:28080',
  );
  assert.equal(serviceUrl(undefined, 'http://localhost:8080', false), 'http://localhost:8080');
});
