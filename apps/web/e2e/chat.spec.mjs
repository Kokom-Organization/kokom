import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.SMOKE_GATEWAY_URL;
async function api(path, token, method = 'GET', body, status = 200) {
  if (/^\/api\/auth\/(signup|login)$/.test(path)) await delay(6500);
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(response.status, `${method} ${path}: ${await response.clone().text()}`).toBe(status);
  return status === 204 ? undefined : response.json();
}
async function login(page, user, path) {
  await page.goto(path);
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(path + '$'));
}
test('two members exchange live text and recorded voice, reload, retry and preserve group features', async ({
  browser,
  page,
}) => {
  test.setTimeout(180000);
  const tag = randomUUID(),
    users = [];
  for (const name of ['Alice', 'Bob']) {
    const email = `chat-${name}-${tag}@kokom.test`,
      password = `Chat-${randomUUID()}`;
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
        organization: `chat-${tag}`,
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
      { name: 'Our little circle' },
      201,
    ),
    path = `/groups/${group.id}`;
  const invite = await api(
    `/api${path}/invites`,
    alice.accessToken,
    'POST',
    { email: bob.email, expiresAt: new Date(Date.now() + 3600000).toISOString(), maxUses: 1 },
    201,
  );
  await api(`/api/invites/${invite.token}/accept`, bob.accessToken, 'POST');
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    permissions: ['microphone'],
  });
  const bobPage = await context.newPage();
  try {
    await login(page, alice, path);
    await delay(6500);
    await login(bobPage, bob, path);
    const saved = await context.storageState();
    expect(
      saved.origins.some((origin) =>
        origin.localStorage.some((item) => item.name === 'kokom.session'),
      ),
    ).toBe(true);
    const reopened = await browser.newContext({
      baseURL: test.info().project.use.baseURL,
      storageState: saved,
    });
    try {
      const reopenedPage = await reopened.newPage();
      await reopenedPage.goto(path);
      await expect(
        reopenedPage.getByRole('heading', { name: 'Our little circle', exact: true }).last(),
      ).toBeVisible();
      await expect(reopenedPage.getByRole('heading', { name: 'Log In', exact: true })).toHaveCount(
        0,
      );
    } finally {
      await reopened.close();
    }
    await expect(
      page.getByRole('heading', { name: 'Our little circle', exact: true }).last(),
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Hello from Alice');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(
      bobPage.locator('.chat-bubble').getByText('Hello from Alice', { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await bobPage.getByRole('textbox', { name: 'Message', exact: true }).fill('Hello from Bob');
    await bobPage.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(
      page.locator('.chat-bubble').getByText('Hello from Bob', { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    // A failed network send retains the original idempotency key for retry.
    await page.route(`**/api/groups/${group.id}/messages`, (route) =>
      route.request().method() === 'POST' ? route.abort() : route.continue(),
    );
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Retry me once');
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry send' })).toBeVisible();
    await page.unroute(`**/api/groups/${group.id}/messages`);
    await page.getByRole('button', { name: 'Retry send' }).click();
    await expect(
      bobPage.locator('.chat-bubble').getByText('Retry me once', { exact: true }),
    ).toHaveCount(1, { timeout: 15000 });
    await page.getByRole('button', { name: 'Record voice message' }).click();
    await expect(page.getByText(/Recording \d+s/)).toBeVisible();
    await expect(page.getByRole('img', { name: 'Microphone volume waveform' })).toBeVisible();
    await delay(1600);
    await page.getByRole('button', { name: 'Stop & preview' }).click();
    await expect(page.getByText('Voice note preview')).toBeVisible();
    await page.getByRole('button', { name: 'Send voice note', exact: true }).click();
    await expect(bobPage.getByRole('button', { name: /Play voice note/ })).toBeVisible({
      timeout: 15000,
    });
    await bobPage.getByRole('button', { name: /Play voice note/ }).click();
    const audio = bobPage.locator('.chat-bubble audio');
    await expect(audio).toHaveCount(1);
    await expect(bobPage.locator('.voice-waveform span')).toHaveCount(40);
    await expect.poll(() => audio.evaluate((el) => el.readyState)).toBeGreaterThanOrEqual(1);
    await audio.evaluate((el) => el.play());
    await expect.poll(() => audio.evaluate((el) => el.currentTime)).toBeGreaterThan(0);
    await bobPage.getByRole('button', { name: 'Playback speed 1 times', exact: true }).click();
    await expect.poll(() => audio.evaluate((el) => el.playbackRate)).toBe(1.5);
    await bobPage.getByRole('slider', { name: 'Seek voice note' }).fill('0.5');
    await expect.poll(() => audio.evaluate((el) => el.currentTime)).toBeGreaterThanOrEqual(0.5);
    await page.reload();
    await expect(
      page.locator('.chat-bubble').getByText('Hello from Alice', { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Play voice note/ })).toBeVisible();
    await page.screenshot({ path: '../../.local/group-chat-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('link', { name: 'Open group details', exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: '../../.local/group-chat-mobile.png', fullPage: true });
    await page.getByRole('link', { name: 'Open group details', exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'Group sections' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Our little circle');
    await page.getByRole('link', { name: 'Back to chat', exact: true }).click();
    await api(`/api${path}/leave`, bob.accessToken, 'POST', undefined, 204);
    await expect(bobPage.getByText('You no longer have access to this chat.')).toBeVisible({
      timeout: 15000,
    });
    await expect(bobPage.locator('.chat-bubble')).toHaveCount(0);
  } finally {
    await context.close();
  }
});
