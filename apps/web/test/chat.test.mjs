import assert from 'node:assert/strict';
import test from 'node:test';
import { createHttpChatApi, messageId } from '../src/features/chat/api.tsx';

test('chat adapter preserves voice bytes, retry key, auth, and fragmented live events', async () => {
  const calls = [],
    key = messageId();
  assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const audio = new Blob(['test voice'], { type: 'audio/webm;codecs=opus' });
  const api = createHttpChatApi({
    baseUrl: 'http://gateway/',
    getAccessToken: () => 'token',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/stream'))
        return new Response(
          new ReadableStream({
            start(controller) {
              for (const chunk of [
                'data: {"type":"ref',
                'resh"}\n',
                '\ndata: {"type":"connected"}\n\n',
                ': heartbeat\n\ndata: {"type":"refresh"}\n\n',
              ])
                controller.enqueue(new TextEncoder().encode(chunk));
              controller.close();
            },
          }),
        );
      if (url.endsWith('/voice') && init.method !== 'POST') return new Response(audio);
      return Response.json({ id: 'message' });
    },
  });
  await api.send('group', { clientMessageId: key, audio, durationMs: 1500 });
  assert.equal(calls[0].url, 'http://gateway/api/groups/group/messages/voice');
  assert.equal(calls[0].init.body, audio);
  assert.equal(calls[0].init.headers['Idempotency-Key'], key);
  assert.equal(calls[0].init.headers['X-Voice-Duration-Ms'], '1500');
  assert.equal(calls[0].init.headers['Content-Type'], 'audio/webm');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer token');
  await api.send('group', { clientMessageId: key, text: 'Hello' });
  assert.deepEqual(JSON.parse(calls[1].init.body), { clientMessageId: key, text: 'Hello' });
  let refreshes = 0;
  await api.watch('group', () => refreshes++, new AbortController().signal);
  assert.equal(refreshes, 2);
  assert.equal(await (await api.audio('message')).text(), 'test voice');
});

test('shared photo adapter preserves retry key and requests server-filtered older media', async () => {
  const calls = [];
  const api = createHttpChatApi({
    baseUrl: 'http://gateway',
    getAccessToken: () => 'member',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return Response.json({ id: 'message' });
    },
  });
  await api.send('group', {
    clientMessageId: 'stable-photo-key',
    shared: { kind: 'PHOTO', id: 'photo-id' },
  });
  assert.equal(calls[0].url, 'http://gateway/api/groups/group/messages/shared');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    clientMessageId: 'stable-photo-key',
    kind: 'PHOTO',
    id: 'photo-id',
  });
  await api.list('group', 'older-cursor', 'PHOTO');
  assert.equal(
    calls[1].url,
    'http://gateway/api/groups/group/messages?before=older-cursor&kind=PHOTO',
  );
  assert.equal(calls[1].init.headers.Authorization, 'Bearer member');
});
