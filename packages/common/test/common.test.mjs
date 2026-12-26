import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import { z } from 'zod';
import {
  AppError,
  createLogger,
  identifyRequest,
  errorHandler,
  parsePagination,
  buildPage,
  loadEnv,
} from '../src/index.ts';

test('request IDs and public errors remain consistent and redact unexpected failure details', async (t) => {
  const records = [];
  const destination = new Writable({
    write(chunk, _encoding, done) {
      records.push(JSON.parse(String(chunk)));
      done();
    },
  });
  const logger = createLogger('test', 'info', destination);
  const app = express();
  app.use(identifyRequest(logger));
  app.get('/expected', () => {
    throw new AppError('RULE_VIOLATION', 'Group is full');
  });
  app.get('/unexpected', () => {
    throw new Error('private database credential');
  });
  app.use(errorHandler(logger));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const id = '00000000-0000-4000-8000-000000000001';
  const expected = await fetch(`http://127.0.0.1:${server.address().port}/expected`, {
    headers: { 'x-request-id': id },
  });
  assert.equal(expected.status, 422);
  assert.equal(expected.headers.get('x-request-id'), id);
  assert.equal((await expected.json()).error.requestId, id);
  const unexpected = await fetch(`http://127.0.0.1:${server.address().port}/unexpected`);
  assert.equal(unexpected.status, 500);
  assert.doesNotMatch(await unexpected.text(), /credential/);
  logger.info(
    {
      authorization: 'private-token',
      accessToken: 'private-access',
      req: { headers: { cookie: 'private-cookie' } },
    },
    'redaction',
  );
  assert.doesNotMatch(JSON.stringify(records), /private-/);
});
test('pagination bounds and environment errors reject malformed inputs without exposing values', () => {
  assert.deepEqual(parsePagination({ limit: '2' }), { limit: 2 });
  assert.deepEqual(buildPage([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 2), {
    items: [{ id: 'a' }, { id: 'b' }],
    nextCursor: 'b',
  });
  for (const limit of ['0', '101', '1.5', ['2', '3']])
    assert.throws(() => parsePagination({ limit }));
  assert.throws(
    () => loadEnv(z.object({ PASSWORD: z.string().min(20) }), { PASSWORD: 'secret-value' }),
    (e) => e.message.includes('PASSWORD') && !e.message.includes('secret-value'),
  );
});
