import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPair, exportPKCS8, exportSPKI, SignJWT } from 'jose';
import { createExpenseServiceSigner, createExpenseServiceVerifier } from '../src/service.ts';

test('service credentials are short-lived, pinned, scoped and isolated from user tokens', async () => {
  const keys = await generateKeyPair('RS256', { extractable: true });
  const other = await generateKeyPair('RS256', { extractable: true });
  const sign = await createExpenseServiceSigner(await exportPKCS8(keys.privateKey));
  const verify = await createExpenseServiceVerifier([
    await exportSPKI(other.publicKey),
    await exportSPKI(keys.publicKey),
  ]);
  const actor = await verify(await sign());
  assert.equal(actor.id, 'expense');
  assert.equal(actor.role, 'SERVICE');
  await assert.rejects(verify(), { code: 'UNAUTHORIZED' });
  const base = () =>
    new SignJWT({ scope: 'expense:notify' })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer('kokom-expense')
      .setSubject('expense')
      .setAudience('kokom-group:expense-notifications')
      .setIssuedAt()
      .setExpirationTime('60s')
      .setJti('test-event');
  for (const jwt of [
    base().setAudience('other'),
    base().setExpirationTime('1h'),
    base().setExpirationTime(Math.floor(Date.now() / 1000) - 1),
    base().setIssuer('kokom-identity'),
  ]) {
    await assert.rejects(verify(`Bearer ${await jwt.sign(keys.privateKey)}`), {
      code: 'UNAUTHORIZED',
    });
  }
  assert.equal((await verify(`Bearer ${await base().sign(other.privateKey)}`)).id, 'expense');
  const pinned = await createExpenseServiceVerifier([await exportSPKI(keys.publicKey)]);
  await assert.rejects(pinned(`Bearer ${await base().sign(other.privateKey)}`), {
    code: 'UNAUTHORIZED',
  });
});
