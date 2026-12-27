import assert from 'node:assert/strict';
import test from 'node:test';
import { photoStorageUrl } from '../src/features/groups/http-api.ts';
import { uploadPhoto } from '../src/features/groups/photo-upload.ts';
import { createHttpEventApi } from '../src/features/events/http-api.ts';
import { createHttpLocationApi } from '../src/features/location/http-api.ts';
import { loadRsvpSummary } from '../src/features/events/rsvp-summary.ts';

const jwt = (id) =>
  `header.${Buffer.from(JSON.stringify({ sub: id, role: 'USER' })).toString('base64url')}.signature`;
const json = (value) =>
  new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

test('photo confirmation happens only after successful binary upload; failures never confirm', async () => {
  const previous = globalThis.fetch;
  const steps = [];
  const file = new File([new Uint8Array([137, 80, 78, 71])], 'photo.png', { type: 'image/png' });
  const api = {
    getRules: () => ({ 'media.maxImageBytes': 1000 }),
    requestPhotoUploadUrl: async () => {
      steps.push('url');
      return { uploadUrl: 'https://storage.test/image', objectKey: 'photo' };
    },
    confirmPhoto: async (_group, input) => {
      steps.push('confirm');
      assert.equal(input.sizeBytes, 4);
      return input;
    },
  };
  try {
    globalThis.fetch = async (_url, init) => {
      steps.push('put');
      assert.equal(init.body, file);
      assert.equal(init.headers['Content-Type'], 'image/png');
      return new Response(null, { status: 200 });
    };
    await uploadPhoto(api, 'group', file);
    assert.deepEqual(steps, ['url', 'put', 'confirm']);
    steps.length = 0;
    globalThis.fetch = async () => new Response(null, { status: 503 });
    await assert.rejects(uploadPhoto(api, 'group', file), /503/);
    assert.deepEqual(steps, ['url']);
    await assert.rejects(
      uploadPhoto(api, 'group', new File(['x'], 'x.svg', { type: 'image/svg+xml' })),
      /JPEG/,
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test('RSVP selection is restored from later pages and updates after saving', async () => {
  const api = createHttpEventApi({
    baseUrl: 'https://api.test',
    getAccessToken: () => jwt('me'),
    fetchImpl: async (url, init) => {
      if (init.method === 'PUT') return json({ userId: 'me', status: 'MAYBE' });
      return json({
        counts: { YES: 1, MAYBE: 0, NO: 1 },
        items: [
          {
            userId: url.includes('cursor=') ? 'me' : 'other',
            status: url.includes('cursor=') ? 'NO' : 'YES',
          },
        ],
        nextCursor: url.includes('cursor=') ? null : 'next',
      });
    },
  });
  const summary = await loadRsvpSummary(api, 'event');
  assert.equal(summary.items.length, 2);
  assert.equal(api.getMyRsvp('event'), 'NO');
  await api.putRsvp('event', 'MAYBE');
  assert.equal(api.getMyRsvp('event'), 'MAYBE');
});

test('location sharing is isolated by group and user and survives a client reload', async () => {
  const original = globalThis.sessionStorage;
  const storage = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  };
  let user = 'alice';
  const window = {
    startedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  };
  const options = {
    baseUrl: 'https://api.test',
    getAccessToken: () => jwt(user),
    fetchImpl: async (_url, init) =>
      init.method === 'DELETE' ? new Response(null, { status: 204 }) : json(window),
  };
  try {
    const api = createHttpLocationApi(options);
    await api.startSharing('one', 30);
    assert.deepEqual(await api.getMyShare('one'), window);
    assert.equal(await api.getMyShare('two'), null);
    const reloaded = createHttpLocationApi(options);
    assert.deepEqual(await reloaded.getMyShare('one'), window);
    user = 'bob';
    assert.equal(await reloaded.getMyShare('one'), null);
    user = 'alice';
    await reloaded.stopSharing('one');
    assert.equal(await createHttpLocationApi(options).getMyShare('one'), null);
  } finally {
    if (original === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = original;
  }
});

test('local photo proxy preserves signed path/query and leaves external storage URLs intact', () => {
  const local =
    'http://s3.localhost.floci.io:4566/kokom-photos/groups/image.png?X-Amz-Signature=abc&X-Amz-Expires=300';
  assert.equal(
    photoStorageUrl(local, true),
    '/_storage/kokom-photos/groups/image.png?X-Amz-Signature=abc&X-Amz-Expires=300',
  );
  assert.equal(photoStorageUrl(local, false), local);
  const external = 'https://bucket.s3.amazonaws.com/photo.png?X-Amz-Signature=abc';
  assert.equal(photoStorageUrl(external, true), external);
  assert.equal(
    photoStorageUrl('http://s3.localhost.floci.io:4566/another-bucket/photo.png', true),
    'http://s3.localhost.floci.io:4566/another-bucket/photo.png',
  );
});
