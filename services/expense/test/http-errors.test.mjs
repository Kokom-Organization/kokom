import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import express from 'express';
import { createApp } from '../src/app.ts';
import { handleError, identifyRequest, ValidationError } from '../src/http/errors.ts';

async function serve(context, app) {
  const server = app.listen(0, '127.0.0.1');
  context.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

test('unknown routes return the shared error shape and a generated request ID', async (context) => {
  const base = await serve(context, createApp());
  const response = await fetch(base + '/missing', {
    headers: { 'X-Request-Id': 'untrusted-client-value' },
  });
  const body = await response.json();
  assert.equal(response.status, 404);
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.equal(body.error.requestId, response.headers.get('x-request-id'));
  assert.match(body.error.requestId, /^[0-9a-f-]{36}$/);
});

test('malformed JSON returns a validation error', async (context) => {
  const base = await serve(context, createApp());
  const response = await fetch(base + '/missing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{broken',
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'VALIDATION_FAILED');
});

test('a valid gateway request ID is preserved in error headers and bodies', async (context) => {
  const base = await serve(context, createApp());
  const requestId = '00000000-0000-4000-8000-000000000123';
  const response = await fetch(base + '/missing', { headers: { 'X-Request-Id': requestId } });
  assert.equal(response.headers.get('x-request-id'), requestId);
  assert.equal((await response.json()).error.requestId, requestId);
});

test('middleware handles validation errors and hides unexpected error details', async (context) => {
  const app = express();
  app.use(identifyRequest);
  app.get('/invalid', () => {
    throw new ValidationError('Amount is invalid');
  });
  app.get('/broken', () => {
    throw new Error('private database connection details');
  });
  app.use(handleError);
  const base = await serve(context, app);
  const invalid = await fetch(base + '/invalid');
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.message, 'Amount is invalid');
  const broken = await fetch(base + '/broken');
  assert.equal(broken.status, 500);
  const body = await broken.json();
  assert.equal(body.error.code, 'INTERNAL');
  assert.equal(body.error.message, 'An internal error occurred');
});
