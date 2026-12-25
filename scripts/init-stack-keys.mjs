import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { mkdir, readFile, writeFile, chown, chmod } from 'node:fs/promises';

// Mounted only in the one-shot root job; each API receives its own volume.
for (const directory of ['/identity-keys', '/expense-private', '/expense-public']) {
  await mkdir(directory, { recursive: true });
  await chown(directory, 1000, 1000);
  await chmod(directory, directory === '/expense-public' ? 0o755 : 0o700);
}
const privatePath = '/expense-private/expense-private.pem';
let privateKey;
try {
  privateKey = await readFile(privatePath, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  privateKey = generateKeyPairSync('rsa', {
    modulusLength: 3072,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  }).privateKey;
  await writeFile(privatePath, privateKey, { flag: 'wx', mode: 0o600 });
}
const publicKey = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' });
const publicPath = '/expense-public/expense-public.pem';
try {
  const saved = await readFile(publicPath, 'utf8');
  if (saved !== publicKey)
    throw new Error('Expense key volumes do not match; existing keys were preserved');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  await writeFile(publicPath, publicKey, { flag: 'wx', mode: 0o644 });
}
await chown(privatePath, 1000, 1000);
await chmod(privatePath, 0o600);
console.log('Persistent development key volumes initialized; existing keys preserved.');
