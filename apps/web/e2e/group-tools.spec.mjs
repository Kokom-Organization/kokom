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
  expect(response.status, `${method} ${path}: ${response.status}`).toBe(status);
  return status === 204 ? undefined : response.json();
}

test('group history tabs, member management and chat-created event editing work on desktop and mobile', async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  const tag = randomUUID();
  const password = `Tools-${tag}`;
  const users = [];
  for (const name of ['Tools Owner', 'Tools Friend']) {
    const email = `${name.replaceAll(' ', '-').toLowerCase()}-${tag}@kokom.test`;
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
        organization: `tools-${tag}`,
      },
      201,
    );
    users.push({ ...(await api('/api/auth/login', null, 'POST', { email, password })), email });
  }
  const [owner, friend] = users;
  const group = await api(
    '/api/groups',
    owner.accessToken,
    'POST',
    { name: 'Weekend circle' },
    201,
  );
  const invite = await api(
    `/api/groups/${group.id}/invites`,
    owner.accessToken,
    'POST',
    { email: friend.email, maxUses: 1, expiresAt: new Date(Date.now() + 3600000).toISOString() },
    201,
  );
  await api(`/api/invites/${invite.token}/accept`, friend.accessToken, 'POST');
  const second = await api(
    '/api/groups',
    owner.accessToken,
    'POST',
    { name: 'Separate location group' },
    201,
  );
  const path = `/groups/${group.id}`;
  await page.goto(path);
  await page.getByLabel('Email', { exact: true }).fill(owner.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await delay(6500);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('link', { name: 'Open group details', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Group sections' })).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Group sections' })
      .getByRole('link', { name: 'Members', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Tools Friend', { exact: true })).toBeVisible();
  await page.getByLabel('Find a member').fill('no such person');
  await expect(page.getByText('No members match this name.')).toBeVisible();
  await page.getByLabel('Find a member').fill('');
  await page.getByLabel('Manage Tools Friend', { exact: true }).click();
  await page.getByRole('button', { name: 'Make Owner', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Change group owner?' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep as is' }).click();
  expect((await api(`/api/groups/${group.id}`, owner.accessToken)).ownerId).toBe(owner.user.id);
  await page.getByRole('button', { name: 'Add members', exact: true }).click();
  await page.getByRole('button', { name: 'Create invite link' }).click();
  await expect(page.getByLabel('Invite link')).toHaveValue(/\/invites\//);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.screenshot({ path: '../../.local/tools-members-desktop.png', fullPage: true });
  await page
    .getByRole('navigation', { name: 'Group sections' })
    .getByRole('link', { name: 'Settings' })
    .click();
  await page.getByLabel('Group name', { exact: true }).fill('Weekend plans');
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Weekend plans');
  group.name = 'Weekend plans';
  await expect(page.getByRole('link', { name: 'Manage members', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Back to chat', exact: true }).click();
  await page.getByRole('button', { name: 'Attach to chat', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Event', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Dinner together');
  await page.getByLabel('Place (optional)').fill('Main gate');
  await page.getByRole('button', { name: 'Create Event', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.chat-shared-card').filter({ hasText: 'Dinner together' }).click();
  await expect(page.getByRole('heading', { name: 'Dinner together' })).toBeVisible();
  const eventUrl = page.url();
  const yes = () => page.getByRole('button', { name: /Yes.*going/i });
  await yes().click();
  await expect(yes()).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(yes()).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Date & time').fill('2027-12-30T18:30');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Event updated.')).toBeVisible();
  const eventId = new URL(eventUrl).pathname.split('/').at(-1);
  expect((await api(`/api/events/${eventId}`, owner.accessToken)).startsAt).toBe(
    new Date('2027-12-30T18:30').toISOString(),
  );
  await page.goto(`${path}/events`);
  await expect(page.getByText(/1 going/)).toBeVisible();
  await expect(page.getByText('Simulate')).toHaveCount(0);
  await page.screenshot({ path: '../../.local/tools-events-desktop.png', fullPage: true });

  await page.goto(`${path}/photos`);
  await expect(page.getByRole('heading', { name: 'Shared media', exact: true })).toBeVisible();
  await expect(page.getByText('No photos shared yet', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Choose photos', { exact: true })).toHaveCount(0);
  await page.goto(`${path}/location`);
  await expect(
    page.getByRole('link', { name: 'Manage location in chat', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share my location', exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const screen of ['events', 'photos', 'members', 'expenses', 'location', 'settings']) {
    await page.goto(`${path}/${screen}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(group.name);
    await expect(
      page.getByRole('navigation', { name: 'Group sections' }).getByRole('link', {
        name: screen === 'photos' ? 'Media' : screen.charAt(0).toUpperCase() + screen.slice(1),
        exact: true,
      }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toHaveCount(0);
    if (screen === 'photos')
      await expect(page.getByRole('heading', { name: 'Shared media', exact: true })).toBeVisible();
    if (screen === 'events')
      await expect(page.getByRole('link', { name: 'Dinner together', exact: true })).toBeVisible();
    if (screen === 'members')
      await expect(page.getByText('Tools Friend', { exact: true })).toBeVisible();
    if (screen === 'location')
      await expect(page.getByRole('heading', { name: 'Sharing now (0)' })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: `../../.local/tools-${screen}-mobile.png`, fullPage: true });
  }
  await page.goto(eventUrl);
  await page.getByRole('button', { name: 'Cancel Event', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Cancel this event?' })
    .getByRole('button', { name: 'Cancel event', exact: true })
    .click();
  await expect(page.getByText('Event canceled.', { exact: true })).toBeVisible();
  await page.goto(`${path}/members`);
  await page.getByLabel('Manage Tools Friend', { exact: true }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Remove this member?' })
    .getByRole('button', { name: 'Remove member', exact: true })
    .click();
  await expect(page.getByText('Removed Tools Friend.', { exact: true })).toBeVisible();
  expect((await api(`/api/groups/${group.id}/members`, owner.accessToken)).items).toHaveLength(1);
});
