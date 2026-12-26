import { setTimeout as delay } from 'node:timers/promises';
export async function waitFor(
  check: () => Promise<unknown>,
  options: { timeoutMs?: number; intervalMs?: number; description?: string } = {},
) {
  const timeout = options.timeoutMs ?? 30000;
  const deadline = performance.now() + timeout;
  let lastError: unknown;
  while (performance.now() < deadline) {
    try {
      if (await check()) return;
    } catch (error) {
      lastError = error;
    }
    await delay(Math.min(options.intervalMs ?? 250, Math.max(0, deadline - performance.now())));
  }
  throw new Error(`Timed out after ${timeout}ms: ${options.description ?? 'condition'}`, {
    cause: lastError,
  });
}
