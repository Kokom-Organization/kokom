import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const result = spawnSync(
  'docker',
  [
    'run',
    '--rm',
    '--volume',
    `${root}:/workspace:ro`,
    '--workdir',
    '/workspace',
    'bufbuild/buf:1.50.0',
    'lint',
  ],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
