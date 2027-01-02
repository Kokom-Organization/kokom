import { test, expect } from '@playwright/test';

const group = '10000000-0000-4000-8000-000000000001';
const event = '60000000-0000-4000-8000-000000000001';
const routes = [
  '/groups',
  '/calls',
  '/media',
  '/expenses',
  '/events',
  '/locations',
  '/private',
  '/groups/new',
  `/groups/${group}`,
  ...['members', 'settings', 'photos', 'album', 'expenses', 'events', 'calls', 'location'].map(
    (section) => `/groups/${group}/${section}`,
  ),
  `/events/${event}`,
  '/profile',
  '/settings',
  ...['appearance', 'notifications', 'privacy', 'account'].map((tab) => `/settings?tab=${tab}`),
  '/invites',
  '/notifications',
];

async function audit(page) {
  return page.evaluate(() => {
    const rgb = (value) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (color) =>
      color
        .slice(0, 3)
        .map((c) => {
          const s = c / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        })
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => {
      const x = luminance(a),
        y = luminance(b);
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    const background = (element) => {
      const layers = [];
      for (let node = element; node; node = node.parentElement)
        layers.push(rgb(getComputedStyle(node).backgroundColor));
      return layers
        .reverse()
        .reduce(
          (base, c) =>
            c.length < 3
              ? base
              : c
                  .slice(0, 3)
                  .map((channel, i) => channel * (c[3] ?? 1) + base[i] * (1 - (c[3] ?? 1))),
          [255, 255, 255],
        );
    };
    const issues = [];
    const app = document.querySelector('.ws-app') ?? document.documentElement;
    if (app.scrollWidth > innerWidth + 1)
      issues.push(`Horizontal overflow: ${app.scrollWidth}/${innerWidth}`);
    for (const field of document.querySelectorAll(
      'input:not([type=checkbox],[type=radio],[type=range],[type=file],[type=hidden],[type=color]),textarea,select',
    )) {
      if (!field.getClientRects().length || field.disabled) continue;
      const check = () => {
        const style = getComputedStyle(field);
        const bg = background(field);
        const foreground = rgb(style.webkitTextFillColor || style.color);
        if (ratio(foreground, bg) < 4.5)
          issues.push(
            `${field.id || field.getAttribute('aria-label') || field.tagName}: text contrast ${ratio(foreground, bg).toFixed(2)}`,
          );
        if (field.getAttribute('placeholder')) {
          const placeholder = rgb(getComputedStyle(field, '::placeholder').color);
          if (ratio(placeholder, bg) < 4.5)
            issues.push(
              `${field.id || field.tagName}: placeholder contrast ${ratio(placeholder, bg).toFixed(2)}`,
            );
        }
      };
      check();
      field.focus();
      check();
      field.blur();
    }
    for (const element of document.querySelectorAll(
      'h1,h2,h3,h4,p,span,strong,small,time,button,a,label,summary,td,th,legend,dt,dd',
    )) {
      const ownText = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
        .trim();
      if (
        !/[A-Za-z0-9]/.test(ownText) ||
        !element.getClientRects().length ||
        element.closest(':disabled')
      )
        continue;
      const style = getComputedStyle(element);
      if (Number(style.opacity) < 0.9) continue;
      const minimum =
        parseFloat(style.fontSize) >= 24 ||
        (parseFloat(style.fontSize) >= 18.66 && Number(style.fontWeight) >= 700)
          ? 3
          : 4.5;
      const contrast = ratio(rgb(style.color), background(element));
      if (contrast < minimum)
        issues.push(`Text "${ownText.slice(0, 45)}": contrast ${contrast.toFixed(2)}`);
    }
    return issues;
  });
}

for (const theme of ['dark', 'light']) {
  for (const width of [390, 820, 1440]) {
    test(`${theme} theme at ${width}px: routes, readable inputs and no viewport overflow`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('kokom.appearance', value), theme);
      for (const path of routes) {
        await page.goto(path);
        await expect(
          path === '/groups' && width <= 1000
            ? page.getByRole('complementary', { name: 'Conversations' })
            : page.getByRole('main'),
        ).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-appearance', theme);
        await expect(page.locator('.ws-content').getByText(/^Loading/i)).toHaveCount(0);
        await page.waitForTimeout(150);
        expect(await audit(page), path).toEqual([]);
        if (
          ['/events', '/settings', `/groups/${group}`, `/groups/${group}/expenses`].includes(path)
        )
          await page.screenshot({
            path: `../../.local/redesign/${theme}-${width}-${path.replace(/\//g, '_')}.png`,
          });
      }
      await page.goto('/profile');
      await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
      await page.getByLabel('Email', { exact: true }).fill('admin@kokom.local');
      await page.getByLabel('Password', { exact: true }).fill('kokom-dev-pass');
      await page.getByRole('button', { name: 'Log in', exact: true }).click();
      await expect(page).toHaveURL(/\/groups$/);
      for (const path of ['/admin/users', '/admin/groups', '/admin/rules', '/admin/reports']) {
        await page.evaluate((next) => {
          history.pushState({}, '', next);
          window.dispatchEvent(new PopStateEvent('popstate'));
        }, path);
        await expect(page.locator('.ws-content').getByText(/^Loading/i)).toHaveCount(0);
        await page.waitForTimeout(150);
        expect(await audit(page), path).toEqual([]);
      }
      await page.goto('/settings');
      await page.getByRole('tab', { name: 'Account', exact: true }).click();
      await page.getByRole('button', { name: 'Log out', exact: true }).click();
      await expect(page).toHaveURL(/\/login$/);
      expect(await audit(page), 'login').toEqual([]);
      await page.getByRole('link', { name: 'Create an account', exact: true }).click();
      expect(await audit(page), 'signup').toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}

test('full-width event search, calendar download and persistent settings', async ({ page }) => {
  await page.goto('/events');
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search events', exact: true }).fill('Sunset');
  await page
    .getByRole('link')
    .filter({ has: page.getByRole('heading', { name: 'Sunset Seafood Dinner' }) })
    .click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  expect((await download).suggestedFilename()).toBe('kokom-event.ics');
  await page.goto('/settings');
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByLabel('Colour theme').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await page.reload();
  await expect(page.getByLabel('Colour theme')).toHaveValue('light');
});
