import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import supertest from 'supertest';
import { randomUUID } from 'node:crypto';
import { createSecureRoutes } from '../src/http/routes/secure.routes.ts';
import { AppError, createErrorHandler, createLogger } from '../src/adapters/common.ts';
test('encrypted routes keep outbox capabilities separate from account auth and reject invalid payloads', async () => {
  const uid = randomUUID(),
    room = randomUUID();
  let senderCalls = 0;
  const service = {
    async requireActive() {},
    async identity(id) {
      assert.equal(id, uid);
      return { publicKey: 'own-only' };
    },
    async ticketUser(token) {
      if (token !== 'a'.repeat(43)) throw new AppError('UNAUTHORIZED', 'Invalid ticket');
      return uid;
    },
    async send(id, actor, authorization, input, ticket) {
      senderCalls++;
      assert.equal(id, room);
      assert.equal(actor, uid);
      assert.equal(ticket, true);
      assert.equal(authorization, '');
      return { message: { id: randomUUID() }, replay: false };
    },
  };
  const auth = {
    requireAuth: () => (req, _res, next) => {
      if (req.get('authorization') !== 'Bearer valid')
        return next(new AppError('UNAUTHORIZED', 'Bearer token required'));
      req.user = { id: uid, role: 'USER' };
      next();
    },
  };
  const app = express();
  app.use(express.json());
  app.use(createSecureRoutes(service, auth));
  app.use(createErrorHandler(createLogger('secure-route-test', 'silent')));
  const api = supertest(app);
  await api.get('/api/secure/identity').set('X-Kokom-Outbox', 'a'.repeat(43)).expect(401);
  await api
    .get('/api/secure/identity?userId=someone-else')
    .set('Authorization', 'Bearer valid')
    .expect(200);
  await api
    .post('/api/secure/background')
    .set('X-Kokom-Outbox', 'b'.repeat(43))
    .send({})
    .expect(401);
  const message = {
    clientId: randomUUID(),
    envelope: {
      version: 1,
      recipients: [{ userId: uid, fingerprint: 'a'.repeat(40) }],
      ciphertext: '-----BEGIN PGP MESSAGE-----' + '.'.repeat(110),
    },
  };
  await api
    .post('/api/secure/background')
    .set('X-Kokom-Outbox', 'a'.repeat(43))
    .send({
      roomId: room,
      message: {
        ...message,
        envelope: { ...message.envelope, ciphertext: 'Plaintext is not accepted' },
      },
    })
    .expect(400);
  assert.equal(senderCalls, 0);
  await api
    .post('/api/secure/background')
    .set('X-Kokom-Outbox', 'a'.repeat(43))
    .send({ roomId: room, message })
    .expect(201);
  assert.equal(senderCalls, 1);
  await api
    .post(`/api/secure/rooms/${room}/messages`)
    .set('Authorization', 'Bearer valid')
    .send({ clientId: randomUUID(), text: 'Unencrypted body' })
    .expect(400);
});
