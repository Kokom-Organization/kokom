// Compatibility entrypoint for the shared @kokom/testing fake services.
import { fileURLToPath } from 'node:url';
import { startFakes, fixtures } from '@kokom/testing';
export { startFakes, fixtures };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const fakes = await startFakes();
  console.log('Development-only fixtures', fixtures);
  console.log('Alice access token:', await fakes.token());
  console.log('Bob access token:', await fakes.token(fixtures.bob));
  process.once('SIGINT', () => void fakes.close());
  process.once('SIGTERM', () => void fakes.close());
}
