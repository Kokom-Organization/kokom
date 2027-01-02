import assert from 'node:assert/strict';
import test from 'node:test';
import { receiptState } from '../src/features/chat/MessageReceipt.tsx';
import { createHttpChatApi } from '../src/features/chat/api.tsx';

test('delivery ticks only advance after all recipients acknowledge; empty or partial counts remain sent', () => {
  assert.equal(receiptState({}), 'sent');
  assert.equal(receiptState({ recipients: 0, delivered: 0, seen: 0 }), 'sent');
  assert.equal(receiptState({ recipients: 2, delivered: 1, seen: 1 }), 'sent');
  assert.equal(receiptState({ recipients: 2, delivered: 2, seen: 1 }), 'delivered');
  assert.equal(receiptState({ recipients: 2, delivered: 2, seen: 2 }), 'read');
});
test('receipt adapter uses authenticated, bounded acknowledgement endpoint', async () => {
  let captured;
  const api = createHttpChatApi({
    baseUrl: 'https://kokom.example',
    getAccessToken: () => 'session',
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(null, { status: 204 });
    },
  });
  await api.acknowledge('room', ['message'], 'read');
  assert.equal(captured.url, 'https://kokom.example/api/groups/room/messages/receipts');
  assert.equal(captured.init.headers.Authorization, 'Bearer session');
  assert.deepEqual(JSON.parse(captured.init.body), { ids: ['message'], state: 'read' });
});
