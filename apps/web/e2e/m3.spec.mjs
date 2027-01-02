import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.SMOKE_GATEWAY_URL;
async function api(path, token, method = 'GET', body, status = 200) {
  // Exercise the default gateway auth limit without weakening it for tests.
  if (/^\/api\/auth\/(signup|login)$/.test(path)) await delay(6500);
  const r = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(r.status, `${method} ${path}`).toBe(status);
  return status === 204 ? undefined : r.json();
}
async function fixtures() {
  const tag = randomUUID();
  const users = [];
  for (const name of ['Alice', 'Bob']) {
    const email = `${name.toLowerCase()}-${tag}@kokom.test`,
      password = `Browser-${randomUUID()}`;
    await api(
      '/api/auth/signup',
      null,
      'POST',
      {
        name,
        email,
        password,
        dateOfBirth: '1995-01-01',
        region: 'IN',
        organization: `web-${tag}`,
      },
      201,
    );
    const session = await api('/api/auth/login', null, 'POST', { email, password });
    users.push({ ...session, email, password });
  }
  const [alice, bob] = users;
  const group = await api(
    '/api/groups',
    alice.accessToken,
    'POST',
    { name: `Browser acceptance ${tag}` },
    201,
  );
  const invite = await api(
    `/api/groups/${group.id}/invites`,
    alice.accessToken,
    'POST',
    { email: bob.email, expiresAt: new Date(Date.now() + 3600000).toISOString(), maxUses: 1 },
    201,
  );
  await api(`/api/invites/${invite.token}/accept`, bob.accessToken, 'POST');
  return { alice, bob, group };
}
async function login(page, user, path) {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Log In' })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'));
}

test('real expense lifecycle, three split modes, history, reload, payment retry and route protection', async ({
  page,
}) => {
  const { alice, bob, group } = await fixtures();
  const path = `/groups/${group.id}/expenses`;
  await login(page, alice, path);
  await expect(page.getByRole('heading', { name: 'Expenses & balances' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add expense', exact: true })).toBeEnabled();
  const add = async (description, mode, total, amounts = []) => {
    await page.getByRole('button', { name: 'Add expense', exact: true }).click();
    const form = page.getByRole('form', { name: 'New expense' });
    await form.getByLabel('Description').fill(description);
    await form.getByLabel('Total amount').fill(total);
    await form.getByLabel('Split method').selectOption(mode);
    for (let i = 0; i < amounts.length; i++)
      await form
        .locator('input[inputmode="decimal"]')
        .nth(i + 1)
        .fill(amounts[i]);
    await form.getByRole('button', { name: 'Save expense' }).click();
    await expect(form).toHaveCount(0);
    await page.goto(path);
    await expect(page.getByRole('heading', { name: description, exact: true })).toBeVisible();
  };
  await add('Dinner', 'EQUAL', '12.00');
  await add('Taxi', 'AMOUNT', '10.00', ['4.00', '6.00']);
  await add('Tickets', 'PERCENTAGE', '10.01', ['33.33', '66.67']);
  const dinner = page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Dinner', exact: true }) });
  await dinner.getByRole('button', { name: 'Edit', exact: true }).click();
  const edit = page.getByRole('form', { name: 'Edit expense' });
  await edit.getByLabel('Description').fill('Dinner updated');
  await edit.getByRole('button', { name: 'Save expense' }).click();
  await expect(edit).toHaveCount(0);
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Dinner updated' }) })
    .getByRole('button', { name: 'View shares & history' })
    .click();
  await expect(page.getByText(/· Dinner ·/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dinner updated' })).toBeVisible();
  await page.getByLabel('Paid to').selectOption(bob.user.id);
  await page.getByLabel('Payment amount').fill('1.25');
  let dropped = false;
  const keys = [];
  await page.route(`**/api/groups/${group.id}/settlements`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']);
    if (!dropped) {
      dropped = true;
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Record payment', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry payment' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Payment amount')).toHaveValue('1.25');
  await page.getByRole('button', { name: 'Retry payment' }).click();
  await expect(page.getByText('Payment of 1.25 recorded.')).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  const records = await api(`/api/groups/${group.id}/settlements`, alice.accessToken);
  expect(records.items).toHaveLength(1);
  await page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Taxi', exact: true }) })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await page.getByRole('button', { name: 'Confirm delete', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Taxi', exact: true })).toHaveCount(0);
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Administrator access required' })).toBeVisible();
  await page.goto('/settings?tab=account');
  await page.getByRole('button', { name: /Log out/i }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Log In' })).toBeVisible();
});

test('two independent browsers exchange real LiveKit audio/video and cleanly leave/end', async ({
  browser,
}) => {
  const { alice, bob, group } = await fixtures();
  const remoteOptions = process.env.WEB_BASE_URL?.includes('ngrok')
    ? { extraHTTPHeaders: { 'ngrok-skip-browser-warning': '1' } }
    : {};
  const a = await browser.newContext({
    baseURL: process.env.WEB_BASE_URL,
    permissions: ['microphone', 'camera'],
    ...remoteOptions,
  });
  const b = await browser.newContext({
    baseURL: process.env.WEB_BASE_URL,
    permissions: ['microphone', 'camera'],
    ...remoteOptions,
  });
  await b.addInitScript(() => {
    window.__ringStarts = 0;
    const Audio = window.AudioContext;
    window.AudioContext = class extends Audio {
      createOscillator() {
        window.__ringStarts++;
        return super.createOscillator();
      }
    };
  });
  const first = await a.newPage(),
    second = await b.newPage();
  const errors = [];
  first.on('pageerror', (e) => errors.push(e.message));
  second.on('pageerror', (e) => errors.push(e.message));
  let callId;
  try {
    await login(first, alice, `/groups/${group.id}/calls`);
    await first.getByLabel('Enable video for this call').check();
    await first.getByRole('button', { name: 'Start call', exact: true }).click();
    await expect(first).toHaveURL(/\/calls\/[^/?]+\?video=1$/);
    callId = new URL(first.url()).pathname.split('/').at(-1);
    await first.screenshot({ path: '../../.local/call-prejoin.png', fullPage: true });
    await expect(first.getByRole('status').filter({ hasText: /^connected$/ })).toBeVisible({
      timeout: 15000,
    });
    await expect(first.getByTestId('participant')).toHaveCount(1);
    await expect(first.getByRole('button', { name: 'Mute microphone' })).toBeVisible();
    await first.getByRole('button', { name: 'Enable camera', exact: true }).click();
    await login(second, bob, `/groups/${group.id}/calls`);
    await expect(second.getByText('Incoming group call', { exact: true })).toBeVisible({
      timeout: 15000,
    });
    const popup = second.getByRole('dialog', { name: 'Incoming group call' });
    await expect(popup).toBeVisible();
    if (await popup.getByRole('button', { name: 'Enable ringing sound' }).isVisible())
      await popup.getByRole('button', { name: 'Enable ringing sound' }).click();
    await expect.poll(() => second.evaluate(() => window.__ringStarts)).toBeGreaterThan(0);
    await expect(popup.getByRole('button', { name: 'Silence ringing' })).toBeEnabled();
    const firstRing = await second.evaluate(() => window.__ringStarts);
    await expect
      .poll(() => second.evaluate(() => window.__ringStarts), { timeout: 5000 })
      .toBeGreaterThan(firstRing);
    await second.screenshot({ path: '../../.local/incoming-call.png', fullPage: true });
    await popup.getByRole('button', { name: 'Decline', exact: true }).click();
    await expect(popup).toHaveCount(0);
    const silenced = await second.evaluate(() => window.__ringStarts);
    await delay(3500);
    expect(await second.evaluate(() => window.__ringStarts)).toBe(silenced);
    await expect(popup).toHaveCount(0);
    const declined = await api(`/api/groups/${group.id}/calls`, alice.accessToken);
    expect(declined.items.find((c) => c.id === callId).status).not.toBe('ENDED');
    await first.getByRole('button', { name: 'End for everyone' }).click();
    await first.getByRole('button', { name: 'Confirm end call' }).click();
    await first.goto(`/groups/${group.id}/calls`);
    await first.getByRole('button', { name: 'Start call', exact: true }).click();
    await expect(first).toHaveURL(/\/calls\/[^/?]+\?video=1$/);
    callId = new URL(first.url()).pathname.split('/').at(-1);
    await expect(first.getByRole('status').filter({ hasText: /^connected$/ })).toBeVisible({
      timeout: 20000,
    });
    await first.getByRole('button', { name: 'Enable camera', exact: true }).click();
    await expect(popup).toBeVisible({ timeout: 15000 });
    await popup.getByRole('button', { name: 'Answer call', exact: true }).click();
    await expect(second.getByRole('status').filter({ hasText: /^connected$/ })).toBeVisible({
      timeout: 15000,
    });
    await expect(second.getByRole('button', { name: 'Mute microphone' })).toBeVisible();
    await second.getByRole('button', { name: 'Enable camera', exact: true }).click();
    for (const page of [first, second]) {
      await expect(page.getByTestId('participant')).toHaveCount(2);
      await expect
        .poll(() =>
          page
            .locator('video')
            .evaluateAll(
              (videos) => videos.filter((v) => v.readyState >= 2 && v.videoWidth > 0).length,
            ),
        )
        .toBe(2);
      await expect
        .poll(() =>
          page
            .locator('audio')
            .evaluateAll((audios) => audios.filter((a) => a.readyState >= 2 && !a.paused).length),
        )
        .toBeGreaterThan(0);
    }
    await first.getByRole('button', { name: 'Mute microphone' }).click();
    await first.screenshot({ path: '../../.local/call-connected.png', fullPage: true });
    await first.setViewportSize({ width: 390, height: 844 });
    await expect(first.getByRole('navigation', { name: 'Mobile navigation' })).toHaveCount(0);
    await expect(first.getByRole('button', { name: 'Enable microphone' })).toBeInViewport();
    await expect(first.getByRole('button', { name: 'Turn camera off' })).toBeInViewport();
    await expect(first.getByRole('button', { name: 'Leave call', exact: true })).toBeInViewport();
    expect(
      await first.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await first.screenshot({ path: '../../.local/call-mobile.png', fullPage: true });
    await expect(first.getByRole('button', { name: 'Enable microphone' })).toBeVisible();
    await second.getByRole('button', { name: 'Leave call', exact: true }).click();
    await expect(second.getByRole('status').filter({ hasText: 'Left call' })).toBeVisible();
    await expect(first.getByTestId('participant')).toHaveCount(1);
    await first.getByRole('button', { name: 'End for everyone' }).click();
    await first.getByRole('button', { name: 'Confirm end call' }).click();
    await expect(first.getByRole('status').filter({ hasText: 'Call ended' })).toBeVisible();
    const history = await api(`/api/groups/${group.id}/calls`, alice.accessToken);
    expect(history.items.find((c) => c.id === callId)?.status).toBe('ENDED');
    // An unanswered alert stops automatically when the caller hangs up.
    await second.goto(`/groups/${group.id}`);
    await second.locator('body').click({ position: { x: 10, y: 10 } });
    await first.goto(`/groups/${group.id}/calls`);
    await first.getByRole('button', { name: 'Start call', exact: true }).click();
    await expect(first).toHaveURL(/\/calls\/[^/?]+\?video=1$/);
    callId = new URL(first.url()).pathname.split('/').at(-1);
    await expect(first.getByRole('status').filter({ hasText: /^connected$/ })).toBeVisible({
      timeout: 20000,
    });
    await expect(popup).toBeVisible({ timeout: 15000 });
    await first.getByRole('button', { name: 'End for everyone' }).click();
    await first.getByRole('button', { name: 'Confirm end call' }).click();
    await expect(popup).toHaveCount(0, { timeout: 10000 });
    const hungUp = await second.evaluate(() => window.__ringStarts);
    await delay(3000);
    expect(await second.evaluate(() => window.__ringStarts)).toBe(hungUp);
    expect(errors).toEqual([]);
  } finally {
    await a.close();
    await b.close();
    if (callId) await api(`/api/calls/${callId}/end`, alice.accessToken, 'POST', undefined, 204);
  }
});
