import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const gateway = process.env.SMOKE_GATEWAY_URL;
async function api(path, token, method = 'GET', body, expected = 200) {
  const response = await fetch(gateway + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  expect(response.status, `${method} ${path}`).toBe(expected);
  return expected === 204 ? undefined : response.json();
}
test('single sent tick, double delivered ticks and blue read ticks follow real recipient acknowledgements', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const users = [];
  for (const name of ['Alice', 'Bob']) {
    const email = `receipt-${randomUUID()}@kokom.test`,
      password = `Receipt-${randomUUID()}`;
    await delay(6500);
    await api(
      '/api/auth/signup',
      null,
      'POST',
      {
        email,
        password,
        name,
        dateOfBirth: '1995-01-01',
        region: 'IN',
        organization: 'receipt-validation',
      },
      201,
    );
    await delay(6500);
    users.push({ ...(await api('/api/auth/login', null, 'POST', { email, password })), email });
  }
  const [alice, bob] = users;
  const group = await api(
    '/api/groups',
    alice.accessToken,
    'POST',
    { name: 'Delivery status validation' },
    201,
  );
  const invite = await api(
    `/api/groups/${group.id}/invites`,
    alice.accessToken,
    'POST',
    { email: bob.email, maxUses: 1, expiresAt: new Date(Date.now() + 3600000).toISOString() },
    201,
  );
  await api(`/api/invites/${invite.token}/accept`, bob.accessToken, 'POST');
  const baseURL = test.info().project.use.baseURL;
  const first = await browser.newContext({ baseURL }),
    second = await browser.newContext({ baseURL });
  for (const [context, user] of [
    [first, alice],
    [second, bob],
  ])
    await context.addInitScript(
      (tokens) => localStorage.setItem('kokom.session', JSON.stringify(tokens)),
      { accessToken: user.accessToken, refreshToken: user.refreshToken },
    );
  // Receive messages while hidden; displaying the tab later must be a distinct read acknowledgement.
  await second.addInitScript(() =>
    Object.defineProperty(document, 'visibilityState', {
      get: () => (window.receiptTestVisible ? 'visible' : 'hidden'),
      configurable: true,
    }),
  );
  try {
    const a = await first.newPage(),
      b = await second.newPage();
    await a.goto(`/groups/${group.id}`);
    const text = `Ticks ${randomUUID()}`;
    await a.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
    await a.getByRole('button', { name: 'Send message', exact: true }).click();
    const bubble = a.locator('.chat-message').filter({ hasText: text });
    await expect(bubble.getByRole('img', { name: 'Sent', exact: true })).toBeVisible();
    await b.goto(`/groups/${group.id}`);
    await expect(b.getByText(text, { exact: true })).toBeVisible();
    await a.bringToFront();
    await expect(bubble.getByRole('img', { name: 'Delivered', exact: true })).toBeVisible({
      timeout: 15000,
    });
    await expect(bubble.getByRole('img', { name: 'Read', exact: true })).toHaveCount(0);
    await b.evaluate(() => {
      window.receiptTestVisible = true;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const read = bubble.getByRole('img', { name: 'Read', exact: true });
    await expect(read).toBeVisible({ timeout: 15000 });
    await expect(read).toHaveClass(/is-read/);
    await a.reload();
    await expect(
      a
        .locator('.chat-message')
        .filter({ hasText: text })
        .getByRole('img', { name: 'Read', exact: true }),
    ).toBeVisible();
  } finally {
    await first.close();
    await second.close();
  }
});
