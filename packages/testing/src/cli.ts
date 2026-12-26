import { startFakes } from './fakes.ts';
import { TEST_USERS, fixtures, DEFAULT_TEST_RULES } from './fixtures.ts';

const [command, name = 'alice'] = process.argv.slice(2);
if (command === 'fixtures') {
  console.log(
    JSON.stringify(
      { users: TEST_USERS, groupId: fixtures.group, rules: DEFAULT_TEST_RULES },
      null,
      2,
    ),
  );
} else if (command === 'token') {
  if (process.env.NODE_ENV === 'production') throw new Error('Test tokens are development-only');
  if (!Object.hasOwn(TEST_USERS, name)) throw new Error('Choose alice, bob, charlie or admin');
  const port = Number(process.env.FAKE_JWKS_PORT ?? '4001');
  const response = await fetch(
    `http://127.0.0.1:${port}/__testing/token?user=${encodeURIComponent(name)}`,
    { signal: AbortSignal.timeout(3000) },
  );
  if (!response.ok)
    throw new Error('Start pnpm fakes first; the token must use that running fake server’s key.');
  const result = (await response.json()) as { accessToken: string };
  console.log(result.accessToken);
} else if (command === 'fakes') {
  const servers = await startFakes({
    group: Number(process.env.FAKE_GROUP_PORT ?? '5003'),
    identity: Number(process.env.FAKE_IDENTITY_PORT ?? '5001'),
    jwks: Number(process.env.FAKE_JWKS_PORT ?? '4001'),
  });
  console.log('Development fakes started. Set AUTH_ALLOW_TEST_KEY=true and use pnpm token alice.');
  console.log(JSON.stringify(servers.env, null, 2));
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await servers.close();
  };
  process.once('SIGINT', () => {
    void stop();
  });
  process.once('SIGTERM', () => {
    void stop();
  });
} else {
  throw new Error('Use fakes, token [alice|bob|charlie|admin], or fixtures');
}
