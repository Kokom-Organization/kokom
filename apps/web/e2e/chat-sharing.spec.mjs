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
  expect(response.status, `${method} ${path}`).toBe(status);
  return status === 204 ? undefined : response.json();
}
async function login(page, user, path) {
  await page.goto(path);
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await delay(6500);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open group details', exact: true })).toBeVisible();
}
async function attach(page, name) {
  await page.getByRole('button', { name: 'Attach to chat', exact: true }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

test('chat shares two photos once, restores Media history for both members and shares expense, event and map cards', async ({
  page,
  browser,
  context,
}) => {
  test.setTimeout(240000);
  const tag = randomUUID(),
    users = [];
  for (const name of ['Share Owner', 'Share Friend']) {
    const email = `${name.replaceAll(' ', '-').toLowerCase()}-${tag}@kokom.test`,
      password = `Share-${tag}`;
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
        organization: `share-${tag}`,
      },
      201,
    );
    users.push({
      ...(await api('/api/auth/login', null, 'POST', { email, password })),
      email,
      password,
    });
  }
  const [owner, friend] = users;
  const group = await api(
    '/api/groups',
    owner.accessToken,
    'POST',
    { name: 'Weekend memories' },
    201,
  );
  const path = `/groups/${group.id}`;
  const invite = await api(
    `/api${path}/invites`,
    owner.accessToken,
    'POST',
    { email: friend.email, maxUses: 1, expiresAt: new Date(Date.now() + 3600000).toISOString() },
    201,
  );
  await api(`/api/invites/${invite.token}/accept`, friend.accessToken, 'POST');
  await login(page, owner, path);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Attach to chat' }).click();
  await expect(
    page.getByRole('menu', { name: 'Chat attachments' }).getByRole('menuitem'),
  ).toHaveCount(6);
  await page.screenshot({ path: '../../.local/chat-attachment-menu-mobile.png', fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  const png = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 100;
      const brush = canvas.getContext('2d');
      brush.fillStyle = '#b69be6';
      brush.fillRect(0, 0, 100, 100);
      return canvas.toDataURL('image/png').split(',')[1];
    }),
    'base64',
  );
  await attach(page, 'Photos');
  const photoDialog = page.getByRole('dialog', { name: 'Share photos', exact: true });
  await photoDialog.getByLabel('Choose photos', { exact: true }).setInputFiles([
    { name: 'first.png', mimeType: 'image/png', buffer: png },
    { name: 'second.png', mimeType: 'image/png', buffer: png },
  ]);
  let dropped = false;
  const keys = [];
  await page.route(`**/api${path}/messages/shared`, async (route) => {
    const body = route.request().postDataJSON();
    if (body.kind !== 'PHOTO') return route.continue();
    keys.push(body.clientMessageId);
    if (!dropped) {
      dropped = true;
      await route.fetch();
      await route.abort('failed');
    } else await route.continue();
  });
  await photoDialog.getByRole('button', { name: 'Send 2 photos', exact: true }).click();
  await expect(
    photoDialog.getByRole('button', { name: 'Retry unsent photos', exact: true }),
  ).toBeVisible();
  await photoDialog.getByRole('button', { name: 'Retry unsent photos', exact: true }).click();
  await expect(photoDialog).toHaveCount(0);
  await page.unroute(`**/api${path}/messages/shared`);
  expect(keys).toHaveLength(3);
  expect(keys[0]).toBe(keys[2]);
  await expect(page.locator('.chat-messages .chat-photo-button')).toHaveCount(2);
  expect((await api(`/api${path}/photos`, owner.accessToken)).items).toHaveLength(2);
  expect((await api(`/api${path}/messages?kind=PHOTO`, owner.accessToken)).items).toHaveLength(2);
  await page.reload();
  await expect(page.locator('.chat-messages .chat-photo-button')).toHaveCount(2);
  await page.getByRole('link', { name: 'Open group details', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Group sections' })
    .getByRole('link', { name: 'Media', exact: true })
    .click();
  await expect(page.locator('.chat-media-grid .chat-photo-button')).toHaveCount(2);
  await expect(page.getByLabel('Choose photos', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'View shared photo' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Shared photo', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close photo', exact: true }).click();
  await page.reload();
  await expect(page.locator('.chat-media-grid .chat-photo-button')).toHaveCount(2);
  await expect
    .poll(() =>
      page
        .locator('.chat-media-grid img')
        .evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0)),
    )
    .toBe(true);
  await page.screenshot({ path: '../../.local/chat-media-history-mobile.png', fullPage: true });
  const peer = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const peerPage = await peer.newPage();
    await login(peerPage, friend, path);
    await expect(peerPage.locator('.chat-messages .chat-photo-button')).toHaveCount(2);
    await peerPage.getByRole('link', { name: 'Open group details', exact: true }).click();
    await peerPage
      .getByRole('navigation', { name: 'Group sections' })
      .getByRole('link', { name: 'Media', exact: true })
      .click();
    await expect(peerPage.locator('.chat-media-grid .chat-photo-button')).toHaveCount(2);
    await peerPage
      .getByRole('navigation', { name: 'Group sections' })
      .getByRole('link', { name: 'Settings', exact: true })
      .click();
    await expect(peerPage.getByRole('form', { name: 'Rename group' })).toHaveCount(0);
    await expect(peerPage.getByRole('button', { name: 'Leave group', exact: true })).toBeEnabled();
  } finally {
    await peer.close();
  }
  await page.getByRole('link', { name: 'Back to chat', exact: true }).click();
  await attach(page, 'Camera');
  await expect(page.getByLabel('Take or choose a photo')).toHaveAttribute('capture', 'environment');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await attach(page, 'Shared expense');
  const expense = page.getByRole('form', { name: 'New expense', exact: true });
  await expense.getByLabel('Description', { exact: true }).fill('Shared dinner');
  await expense.getByLabel('Total amount', { exact: true }).fill('24.00');
  await expense.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.locator('.chat-shared-card').filter({ hasText: 'Shared dinner' }),
  ).toBeVisible();
  const expenses = (await api(`/api${path}/expenses`, owner.accessToken)).items;
  expect(expenses).toHaveLength(1);
  await page.locator('.chat-shared-card').filter({ hasText: 'Shared dinner' }).click();
  await expect(page).toHaveURL(new RegExp(`expense=${expenses[0].id}`));
  await expect(
    page.getByRole('heading', { name: 'Shared dinner', exact: true }).first(),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Back to chat', exact: true }).click();
  await attach(page, 'Event');
  await page.getByLabel('Title', { exact: true }).fill('Picnic together');
  await page.getByRole('button', { name: 'Create Event', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.locator('.chat-shared-card').filter({ hasText: 'Picnic together' }),
  ).toBeVisible();
  expect((await api(`/api${path}/events`, owner.accessToken)).items).toHaveLength(1);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.9716, longitude: 77.5946 });
  await attach(page, 'Location');
  await page.getByRole('button', { name: 'Share my location', exact: true }).click();
  await expect(page.getByText('Your location is now shared with this group.')).toBeVisible();
  await page.getByRole('button', { name: 'Send location to chat', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.chat-shared-card').filter({ hasText: 'View map' })).toBeVisible();
  const location = (await api(`/api${path}/messages?kind=LOCATION`, owner.accessToken)).items[0];
  expect(Object.keys(location.shared).sort()).toEqual(['id', 'title']);
  await attach(page, 'Voice note');
  await expect(page.getByText(/Recording \d+s/)).toBeVisible();
  await delay(1500);
  await page.getByRole('button', { name: 'Stop & preview', exact: true }).click();
  await page.getByRole('button', { name: 'Send voice note', exact: true }).click();
  await expect(page.getByRole('button', { name: /Play voice note/ }).first()).toBeVisible();
  await page.screenshot({ path: '../../.local/chat-shared-items-mobile.png', fullPage: true });
  await page.getByRole('link', { name: 'Open group details', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Group sections' })
    .getByRole('link', { name: 'Media', exact: true })
    .click();
  await page.getByRole('button', { name: 'Voice notes', exact: true }).click();
  await expect(page.locator('.chat-audio-history .voice-note')).toHaveCount(1);
  await page
    .getByRole('navigation', { name: 'Group sections' })
    .getByRole('link', { name: 'Expenses', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Shared dinner', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('link', { name: 'Back to chat', exact: true }).click();
  await attach(page, 'Location');
  await page.getByRole('button', { name: 'Stop sharing', exact: true }).click();
  await expect(page.getByText(/Location sharing stopped/)).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await api(`/api${path}/members/${friend.user.id}`, owner.accessToken, 'DELETE', undefined, 204);
  await api(`/api${path}/messages?kind=PHOTO`, friend.accessToken, 'GET', undefined, 403);
  const former = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const formerPage = await former.newPage();
    await formerPage.goto(`${path}/expenses`);
    await formerPage.getByLabel('Email', { exact: true }).fill(friend.email);
    await formerPage.getByLabel('Password', { exact: true }).fill(friend.password);
    await delay(6500);
    await formerPage.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(
      formerPage.getByRole('heading', { name: 'Financial history', exact: true }),
    ).toBeVisible();
    await expect(
      formerPage.getByRole('heading', { name: 'Shared dinner', exact: true }),
    ).toBeVisible();
    await expect(
      formerPage.getByRole('button', { name: 'Add expense', exact: true }),
    ).toBeDisabled();
  } finally {
    await former.close();
  }
});
