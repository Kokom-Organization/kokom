import { test, expect } from '@playwright/test';
import { randomInt, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

test('profile save errors retain edits and a retry persists to the real account', async ({
  page,
}) => {
  test.setTimeout(90000);
  const gateway = process.env.SMOKE_GATEWAY_URL;
  const email = `settings-${randomUUID()}@kokom.test`;
  const password = `Settings-${randomUUID()}`;
  const phoneNumber = `+91${randomInt(6000000000, 9999999999)}`;
  const signup = await fetch(`${gateway}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      name: 'Settings Tester',
      dateOfBirth: '1995-01-01',
      region: 'IN',
      organization: 'settings-validation',
    }),
  });
  expect(signup.status).toBe(201);
  await delay(6500);
  const login = await fetch(`${gateway}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(login.status).toBe(200);
  const { accessToken, refreshToken } = await login.json();
  await page.addInitScript(
    (tokens) => localStorage.setItem('kokom.session', JSON.stringify(tokens)),
    { accessToken, refreshToken },
  );
  let attempts = 0;
  await page.route('**/api/users/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    attempts++;
    if (attempts === 1)
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'INTERNAL', message: 'Please try saving again.' } }),
      });
    return route.continue();
  });
  await page.goto('/settings?tab=account');
  const main = page.getByRole('main');
  const name = main.getByLabel('Name', { exact: true });
  const phone = main.getByLabel('Phone (optional)', { exact: true });
  const save = main.getByRole('button', { name: 'Save profile', exact: true });
  await name.fill('  Updated Settings  ');
  await phone.fill(phoneNumber);
  await main
    .getByRole('textbox', { name: 'Bio', exact: true })
    .fill('A profile bio saved to my account.');
  const picture = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#536795';
    ctx.fillRect(0, 0, 32, 32);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await main
    .getByLabel('Profile picture', { exact: true })
    .setInputFiles({
      name: 'profile.png',
      mimeType: 'image/png',
      buffer: Buffer.from(picture, 'base64'),
    });
  await save.click();
  await expect(main.getByRole('alert')).toContainText('Please try saving again.');
  await expect(name).toHaveValue('  Updated Settings  ');
  await expect(phone).toHaveValue(phoneNumber);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(main.getByText('Profile saved.', { exact: true })).toBeVisible();
  expect(attempts).toBe(2);
  await page.reload();
  await expect(name).toHaveValue('Updated Settings');
  await expect(phone).toHaveValue(phoneNumber);
  await expect(main.getByRole('textbox')).toHaveCount(3);
  await expect(main.getByRole('textbox', { name: 'Bio', exact: true })).toHaveValue(
    'A profile bio saved to my account.',
  );
  await expect(main.locator('.app-picture-preview img')).toBeVisible();
  await expect(
    main.getByText(/Effective Rules|Submit a Report|registration\.minAge|ACTIVE/),
  ).toHaveCount(0);
  await main.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});
