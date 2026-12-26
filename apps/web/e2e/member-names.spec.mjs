import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

test('members show saved profile names after login and reload, never shortened IDs', async ({
  page,
}) => {
  const base = process.env.SMOKE_GATEWAY_URL,
    tag = randomUUID(),
    name = 'Original Member Name',
    email = `names-${tag}@kokom.test`,
    password = `Names-${randomUUID()}`;
  async function request(path, token, body, status = 200) {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(status);
    return response.json();
  }
  await delay(6500);
  await request(
    '/api/auth/signup',
    null,
    {
      name,
      email,
      password,
      dateOfBirth: '1995-01-01',
      region: 'IN',
      organization: `names-${tag}`,
    },
    201,
  );
  await delay(6500);
  const session = await request('/api/auth/login', null, { email, password });
  const group = await request(
    '/api/groups',
    session.accessToken,
    { name: 'Display names test' },
    201,
  );
  const peerEmail = `peer-names-${tag}@kokom.test`;
  await delay(6500);
  await request(
    '/api/auth/signup',
    null,
    {
      name: 'Teammate Original Name',
      email: peerEmail,
      password,
      dateOfBirth: '1995-01-01',
      region: 'IN',
      organization: `names-${tag}`,
    },
    201,
  );
  await delay(6500);
  const peer = await request('/api/auth/login', null, { email: peerEmail, password });
  const invite = await request(
    `/api/groups/${group.id}/invites`,
    session.accessToken,
    { email: peerEmail, expiresAt: new Date(Date.now() + 3600000).toISOString(), maxUses: 1 },
    201,
  );
  await request(`/api/invites/${invite.token}/accept`, peer.accessToken, {});
  await page.goto(`/groups/${group.id}/members`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText(`${name} (You)`, { exact: true })).toBeVisible();
  await expect(page.getByText('Teammate Original Name', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(`${name} (You)`, { exact: true })).toBeVisible();
  await expect(page.getByText('Teammate Original Name', { exact: true })).toBeVisible();
  await expect(page.getByText(new RegExp(`User ${session.user.id.slice(0, 8)}`))).toHaveCount(0);
});
