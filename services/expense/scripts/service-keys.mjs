import { generateKeyPairSync } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const directory = process.argv[2];
if (!directory) throw new Error('Supply a new directory for development service keys');
const target = resolve(directory);
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 3072,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
await mkdir(target, { recursive: true, mode: 0o700 });
await writeFile(join(target, 'expense-private.pem'), privateKey, { flag: 'wx', mode: 0o600 });
await writeFile(join(target, 'expense-public.pem'), publicKey, { flag: 'wx', mode: 0o644 });
console.log('Development service keys created; no existing keys were replaced.');
