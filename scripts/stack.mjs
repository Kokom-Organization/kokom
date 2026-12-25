import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = resolve(root, '.local');
const envFile = resolve(directory, 'stack.env');
await mkdir(directory, { recursive: true, mode: 0o700 });
try {
  await writeFile(
    envFile,
    [
      `POSTGRES_PASSWORD=${randomBytes(24).toString('hex')}`,
      `LIVEKIT_API_KEY=dev${randomBytes(8).toString('hex')}`,
      `LIVEKIT_API_SECRET=${randomBytes(32).toString('hex')}`,
      `SEED_DEV_PASSWORD=${randomBytes(24).toString('hex')}`,
      '',
    ].join('\n'),
    { flag: 'wx', mode: 0o600 },
  );
  console.log('Created .local/stack.env with development credentials; keep this file private.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
// Compose and the check process must use the same persisted port settings.
// Explicit shell environment variables retain precedence over the local file.
for (const [key, value] of Object.entries(parseEnv(await readFile(envFile, 'utf8')))) {
  if (process.env[key] === undefined) process.env[key] = value;
}
const [action = 'up', ...extra] = process.argv.slice(2);
if (action === 'prepare') process.exit(0);
const common = [
  'compose',
  '--env-file',
  envFile,
  '-p',
  process.env.STACK_PROJECT ?? 'kokom-shared',
];
if (action === 'check') {
  const result = spawnSync(process.execPath, ['scripts/stack-check.mjs'], {
    cwd: root,
    stdio: 'inherit',
  });
  process.exit(result.status ?? 1);
}
const command = {
  up: ['up', '--build', '-d', '--wait', '--wait-timeout', '240'],
  infra: ['-f', 'docker-compose.infra.yml', 'up', '-d', '--wait', '--wait-timeout', '120'],
  down: ['down'],
  ps: ['ps', '-a'],
  logs: ['logs', '--tail', '100'],
}[action];
if (!command) throw new Error('Expected up, infra, down, ps, logs, check or prepare');
const result = spawnSync('docker', [...common, ...command, ...extra], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
