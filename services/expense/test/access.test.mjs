import assert from 'node:assert/strict';
import test from 'node:test';
import { startFakes, fixtures } from '../scripts/fakes.ts';
import { createAccess } from '../src/integrations/access.ts';

test('JWT verification and real gRPC membership checks work with the PDF contracts', async () => {
  const fakes = await startFakes({ group: 0, identity: 0, jwks: 0 });
  const integration = createAccess(fakes.env);
  try {
    const actor = await integration.access.authenticate('Bearer ' + (await fakes.token()));
    assert.equal(actor.id, fixtures.alice);
    await integration.access.member(fixtures.group, actor);
    await integration.access.participants(fixtures.group, [fixtures.alice, fixtures.bob], actor);
    await integration.access.feature(actor);
    await integration.access.notify(fixtures.group, actor, 'test');
    assert.equal(fakes.forwardedToken, true);
    assert.equal(fakes.notificationCount, 1);
    await assert.rejects(integration.access.member('unknown', actor), /membership/);
    await assert.rejects(
      integration.access.participants(fixtures.group, ['unknown'], actor),
      /participants/,
    );
    await assert.rejects(integration.access.authenticate(), /Bearer/);
    await assert.rejects(integration.access.authenticate('Bearer invalid'), /Invalid/);
  } finally {
    integration.close();
    await fakes.close();
  }
});
