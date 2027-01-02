import { test, expect } from '@playwright/test';

const group = 'Goa Weekend Trip';
const id = '10000000-0000-4000-8000-000000000001';
const conversations = (page) => page.getByRole('complementary', { name: 'Conversations' });
const groupLink = (page) => conversations(page).getByRole('link').filter({ hasText: group });

test('chat keeps call history between messages after hanging up', async ({ page }) => {
  await page.goto(`/groups/${id}`);
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Before our call');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(
    page.locator('[data-message-id]').filter({ hasText: 'Before our call' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Call group', exact: true }).click();
  await page.getByRole('button', { name: 'End call', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/groups/${id}$`));
  const card = page.getByRole('article', { name: 'Audio call', exact: true });
  await expect(card).toContainText('Call ended');
  await expect(card).toContainText('0 people joined');
  await expect(card.getByRole('time')).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('After our call');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(
    page.locator('[data-message-id]').filter({ hasText: 'After our call' }),
  ).toBeVisible();
  const entries = await page.locator('.chat-messages article').allTextContents();
  const before = entries.findIndex((text) => text.includes('Before our call'));
  const call = entries.findIndex((text) => text.includes('Audio call'));
  const after = entries.findIndex((text) => text.includes('After our call'));
  expect(before).toBeLessThan(call);
  expect(call).toBeLessThan(after);
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Calls', exact: true })
    .click();
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Chats', exact: true })
    .click();
  await groupLink(page).click();
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Call ended');
});

test('call controls stay in the viewport and history uses a readable desktop width', async ({
  page,
}) => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 700 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(`/groups/${id}`);
    await page.getByRole('button', { name: 'Call group', exact: true }).click();
    await expect(page.locator('.cr-welcome h2')).toHaveText(group);
    const end = page.locator('.cr-stage').getByRole('button', { name: 'End call', exact: true });
    await expect(page.locator('.cr-toolbar')).toHaveCount(0);
    await expect(end).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole('button', { name: 'Enable microphone', exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await end.click();
    await expect(page).toHaveURL(new RegExp(`/groups/${id}$`));
    await expect(page.locator('.cr-room')).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Calls', exact: true })
    .click();
  await expect(page.locator('.ws-call-record').first()).toBeVisible();
  expect((await page.locator('.ws-call-history').boundingBox()).width).toBeGreaterThan(850);
});

test('notifications live in settings and accounts support profile pictures and bios', async ({
  page,
}) => {
  await page.goto('/profile');
  await expect(page.locator('.ws-topbar').getByRole('link', { name: /Notifications/ })).toHaveCount(
    0,
  );
  await expect(page.getByRole('main').getByText('Organization', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  const picture = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#536795';
    ctx.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Profile picture', { exact: true }).setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from(picture, 'base64'),
  });
  await page
    .getByRole('textbox', { name: 'Bio', exact: true })
    .fill('Coffee, good company, and weekend plans.');
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(page.locator('.ws-profile-avatar img')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Coffee, good company, and weekend plans.');
  await expect(page.locator('.ws-sidebar-profile-avatar img')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Settings', exact: true })
    .click();
  await page.getByRole('tab', { name: 'Notifications', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Recent notifications', exact: true }),
  ).toBeVisible();
  await page.goto(`/groups/${id}/settings`);
  await page.getByLabel('Group profile picture', { exact: true }).setInputFiles({
    name: 'group.png',
    mimeType: 'image/png',
    buffer: Buffer.from(picture, 'base64'),
  });
  await expect(page.getByRole('status')).toContainText('Group picture updated.');
  await expect(page.locator('.group-profile-avatar img')).toBeVisible();
  await page.getByRole('link', { name: 'Back to chat', exact: true }).click();
  await expect(page.locator('.chat-mini-avatar img')).toBeVisible();
});

test('calls with nobody joined disconnect automatically after 30 seconds', async ({ page }) => {
  await page.clock.install();
  await page.goto(`/groups/${id}`);
  await page.getByRole('button', { name: 'Call group', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Audio call', exact: true })).toBeVisible();
  await page.clock.fastForward(31000);
  await expect(page).toHaveURL(new RegExp(`/groups/${id}$`));
  await expect(page.locator('.cr-room')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Join room', exact: true })).toHaveCount(0);
});

test('group call buttons start and open the call directly from chat and group details', async ({
  page,
}) => {
  for (const path of [`/groups/${id}`, `/groups/${id}/members`]) {
    await page.goto(path);
    await page.getByRole('button', { name: 'Call group', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/groups/${id}/calls/[^/?]+\\?video=0$`));
    await expect(page.getByRole('heading', { name: 'Audio call', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Group calls', exact: true })).toHaveCount(0);
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Calls', exact: true })
      .click();
    await expect(page.getByRole('article', { name: `Call in ${group}` })).toHaveCount(1);
  }
});

test('shared locations render a live map card and stopping removes the sender position', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 15.55, longitude: 73.75 });
  await page.addInitScript(() => {
    const gps = navigator.geolocation;
    const watch = gps.watchPosition.bind(gps);
    const clear = gps.clearWatch.bind(gps);
    window.activeLocationWatches = new Set();
    gps.watchPosition = (...args) => {
      const watcher = watch(...args);
      window.activeLocationWatches.add(watcher);
      return watcher;
    };
    gps.clearWatch = (watcher) => {
      window.activeLocationWatches.delete(watcher);
      clear(watcher);
    };
  });
  await page.goto(`/groups/${id}?attach=location`);
  const dialog = page.getByRole('dialog', { name: 'Share location', exact: true });
  await dialog.getByRole('combobox', { name: 'Share for', exact: true }).selectOption('480');
  await dialog.getByRole('button', { name: 'Share my location', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Your location is now shared');
  await dialog.getByRole('button', { name: 'Send location to chat', exact: true }).click();
  const card = page.getByRole('article', { name: 'Shared location card' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Live location · 8 hours');
  await expect(card.locator('.leaflet-container')).toBeVisible();
  await expect(card.getByLabel("Alice's location")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.activeLocationWatches.size)).toBe(1);
  await page.getByRole('button', { name: 'Attach to chat', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Location', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.activeLocationWatches.size)).toBe(1);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.screenshot({ path: '../../.local/shared-location-card.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.querySelector('.ws-app').scrollWidth <= innerWidth),
  ).toBe(true);
  await card.getByRole('button', { name: 'Stop sharing', exact: true }).click();
  await expect(card).toContainText('Location sharing ended');
  await expect(card.getByRole('status')).toHaveText('Location sharing stopped.');
  await expect(card.locator('.leaflet-container')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Stop sharing', exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.activeLocationWatches.size)).toBe(0);
});

test('call history shows attendees in place without redirecting to the call-start page', async ({
  page,
}) => {
  await page.goto(`/groups/${id}/calls`);
  await page.getByRole('button', { name: 'Voice call', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Calls', exact: true })
    .click();
  const row = page.getByRole('main').getByRole('article', { name: `Call in ${group}` });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Joined0 people');
  await expect(row).toContainText('StartedNot started');
  await expect(row).toContainText('Duration0 min');
  await expect(row.locator('dd')).toHaveCount(3);
  await expect(row.getByRole('heading', { name: 'Who joined' })).toBeVisible();
  await expect(row).toContainText('No one joined this call.');
  await row.getByRole('heading', { name: group, exact: true }).click();
  await expect(page).toHaveURL(/\/calls$/);
  await expect(page.getByRole('heading', { name: 'Group calls', exact: true })).toHaveCount(0);
});

test('emoji picker searches the full library, inserts flags and supports Escape on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/groups/${id}`);
  await page.getByRole('button', { name: 'Choose emoji', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Choose an emoji' });
  await picker.getByRole('button', { name: 'Skin tone neutral', exact: true }).click();
  await picker.getByRole('button', { name: 'Skin tone medium', exact: true }).click();
  await expect(
    picker.getByRole('button', { name: 'Skin tone medium', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await picker.getByPlaceholder('Search all emojis').fill('india');
  await picker.getByRole('gridcell', { name: 'flag: India', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('🇮🇳');
  await page.getByRole('button', { name: 'Choose emoji', exact: true }).click();
  await expect(picker).toBeVisible();
  expect(
    await picker.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0;
    }),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
});

test('only chats have a second sidebar while other pages fill the main area', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/groups');
    await expect(conversations(page)).toBeVisible();
    if (width === 1440) {
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.locator('.ws-primary-nav a.active > span')).toBeVisible();
      await page.screenshot({ path: '../../.local/layout-chats.png' });
    }
    for (const path of [
      '/calls',
      '/profile',
      '/settings',
      '/events',
      '/media',
      '/expenses',
      '/notifications',
      '/invites',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('complementary')).toHaveCount(0);
      await expect(page.getByRole('main')).toBeVisible();
      expect(
        await page.evaluate(() => document.querySelector('.ws-app').scrollWidth <= innerWidth),
        path,
      ).toBe(true);
      if (width === 1440 && path === '/calls')
        await page.screenshot({ path: '../../.local/layout-calls.png' });
    }
  }
});

test('profile is separate from settings, opens from the sidebar and saves account edits', async ({
  page,
}) => {
  await page.goto('/people');
  await expect(page).toHaveURL(/\/groups$/);
  await expect(page.locator('.ws-statusbar')).toHaveCount(0);
  await expect(page.locator('.ws-top-actions .ws-new')).toHaveCount(0);
  await expect(
    page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Groups', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'Your profile', exact: true }).click();
  await expect(page).toHaveURL(/\/profile$/);
  const main = page.getByRole('main');
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expect(main.getByRole('heading', { name: 'Account Information' })).toBeVisible();
  await main.getByRole('button', { name: 'Edit Profile', exact: true }).click();
  await main.getByLabel('Name', { exact: true }).fill('Alice Profile');
  await main.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(main.getByRole('heading', { name: 'Alice Profile', exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Settings', exact: true })
    .click();
  await expect(main.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Profile', exact: true })
    .click();
  await expect(main.getByRole('heading', { name: 'Alice Profile', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.querySelector('.ws-app').scrollWidth <= innerWidth),
  ).toBe(true);
  await main.getByRole('button', { name: 'Sign Out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('chat settings apply colours and wallpapers, persist preferences and protect chat previews', async ({
  page,
}) => {
  await page.goto('/settings');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Pink bubble colour', exact: true }).click();
  await main.getByRole('button', { name: 'Subtle Grid', exact: true }).click();
  await main.getByRole('button', { name: 'Apply Theme', exact: true }).click();
  await expect(main.getByRole('status')).toHaveText('Chat theme applied.');
  await page.getByRole('link', { name: 'Chats', exact: true }).click();
  await groupLink(page).click();
  const text = 'A message with the selected theme';
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  const bubble = page.locator('.chat-own .chat-bubble').filter({ hasText: text });
  await expect(bubble).toHaveCSS('background-color', 'rgb(235, 62, 155)');
  await expect(page.locator('.chat-messages')).toHaveCSS('background-image', /radial-gradient/);
  await page.reload();
  await expect(page.locator('.ws-app')).toHaveAttribute('data-chat-theme', 'custom');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(
    main.getByRole('button', { name: 'Pink bubble colour', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await main.getByLabel('Custom photo wallpaper (URL)').fill('javascript:alert(1)');
  await main.getByRole('button', { name: 'Apply Theme', exact: true }).click();
  await expect(main.getByRole('alert')).toContainText('HTTPS');
  await main.getByRole('button', { name: 'Reset to Default', exact: true }).click();
  await expect(page.locator('.ws-app')).not.toHaveAttribute('data-chat-theme', 'custom');
  await main.getByRole('tab', { name: 'Privacy', exact: true }).click();
  await main.getByRole('checkbox', { name: /Hide message previews/ }).check();
  await main.getByRole('tab', { name: 'Notifications', exact: true }).click();
  await main.getByRole('checkbox', { name: /Incoming call alerts/ }).uncheck();
  await page.reload();
  await expect(main.getByRole('checkbox', { name: /Incoming call alerts/ })).not.toBeChecked();
  await page.getByRole('link', { name: 'Chats', exact: true }).click();
  await groupLink(page).click();
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Keep this out of previews');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await page.getByRole('link', { name: 'Chats', exact: true }).click();
  await expect(groupLink(page)).toContainText('New message');
  await expect(groupLink(page)).not.toContainText('Keep this out of previews');
});

test('settings contains essentials and saves profile changes without exposing technical fields', async ({
  page,
}) => {
  await page.goto('/settings');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await main.getByRole('tab', { name: 'Account', exact: true }).click();
  await expect(
    main.getByText(/Effective Rules|Submit a Report|Scope|ACTIVE|registration\.minAge/),
  ).toHaveCount(0);
  await expect(page.getByText('Your people, all together.', { exact: true })).toHaveCount(0);
  await expect(main.getByLabel('Date of birth')).toHaveCount(0);
  const name = main.getByLabel('Name', { exact: true });
  const phone = main.getByLabel('Phone (optional)', { exact: true });
  const save = main.getByRole('button', { name: 'Save profile', exact: true });
  await expect(save).toBeDisabled();
  await name.fill('   ');
  await expect(save).toBeDisabled();
  await name.fill('  Alice Updated  ');
  await phone.fill('+91 90000 00000');
  await save.click();
  await expect(main.getByText('Profile saved.', { exact: true })).toBeVisible();
  await expect(name).toHaveValue('Alice Updated');
  await expect(save).toBeDisabled();
  await page.getByRole('link', { name: 'Chats', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await main.getByRole('tab', { name: 'Account', exact: true }).click();
  await expect(name).toHaveValue('Alice Updated');
  await expect(phone).toHaveValue('+91 90000 00000');
  await phone.fill('');
  await save.click();
  await expect(save).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await main.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await main.getByLabel('Colour theme').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  expect(
    await page.evaluate(() => document.querySelector('.ws-app').scrollWidth <= innerWidth),
  ).toBe(true);
  await main.getByRole('tab', { name: 'Account', exact: true }).click();
  await main.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('right-click chat menu pins, favourites and deletes only the local conversation', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto(`/groups/${id}`);
  const message = 'A message before local deletion';
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(message);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Chats', exact: true }).click();
  await groupLink(page).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: `Options for ${group}` });
  await expect(menu).toBeVisible();
  await page.screenshot({ path: '../../.local/chat-menu-desktop.png' });
  await menu.getByRole('menuitemcheckbox', { name: 'Pin chat', exact: true }).click();
  await expect(page.locator('.ws-conversation').first()).toContainText(group);
  await expect(groupLink(page).getByLabel('Pinned chat')).toBeVisible();
  await groupLink(page).focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Unpin chat' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(groupLink(page)).toBeFocused();
  await groupLink(page).click({ button: 'right' });
  await menu.getByRole('menuitemcheckbox', { name: 'Add to favourites' }).click();
  await page.getByRole('button', { name: 'Favourites', exact: true }).click();
  await expect(groupLink(page)).toBeVisible();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await groupLink(page).click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Delete chat', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Delete this chat?' });
  await expect(confirmation).toContainText('on this device');
  await confirmation.getByRole('button', { name: 'Keep as is' }).click();
  await expect(groupLink(page)).toBeVisible();
  await groupLink(page).click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Delete chat', exact: true }).click();
  await confirmation.getByRole('button', { name: 'Delete chat', exact: true }).click();
  await expect(groupLink(page)).toHaveCount(0);
  // Membership and shared history remain available through the existing group routes.
  await page.evaluate((path) => {
    history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, `/groups/${id}`);
  await expect(page.getByText(message, { exact: true })).toHaveCount(0);
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('A new message restores the chat');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(groupLink(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
});

test('leave group menu respects ownership and uses the existing membership action', async ({
  page,
}) => {
  await page.goto('/groups');
  await groupLink(page).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Leave group', exact: true }).click();
  const owner = page.getByRole('dialog', { name: 'Transfer ownership before leaving' });
  await owner.getByRole('button', { name: 'Manage members' }).click();
  await expect(page).toHaveURL(new RegExp(`/groups/${id}/members$`));
  await page.getByRole('link', { name: 'Chats', exact: true }).click();
  await page.getByRole('link', { name: 'Your profile', exact: true }).click();
  await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('bob@kokom.local');
  await page.getByLabel('Password', { exact: true }).fill('kokom-dev-pass');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await groupLink(page).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Leave group', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Leave this group?' })
    .getByRole('button', { name: 'Leave group', exact: true })
    .click();
  await expect(groupLink(page)).toHaveCount(0);
});

test.describe('phone chat menu', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('long press opens options without navigating; movement cancels it', async ({ page }) => {
    await page.goto('/groups');
    const row = page.locator('.ws-conversation').filter({ hasText: group });
    await row.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      pointerId: 1,
      clientX: 120,
      clientY: 270,
    });
    await row.dispatchEvent('pointermove', {
      pointerType: 'touch',
      pointerId: 1,
      clientX: 120,
      clientY: 310,
    });
    await page.waitForTimeout(650);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await row.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      pointerId: 2,
      clientX: 120,
      clientY: 270,
    });
    const menu = page.getByRole('menu', { name: `Options for ${group}` });
    await expect(menu).toBeVisible();
    await row.dispatchEvent('pointerup', { pointerType: 'touch', pointerId: 2 });
    await row.dispatchEvent('click');
    await expect(page).toHaveURL(/\/groups$/);
    const bounds = await menu.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: '../../.local/chat-menu-mobile.png' });
    await menu.getByRole('menuitemcheckbox', { name: 'Add to favourites' }).tap();
    await page.getByRole('button', { name: 'Favourites', exact: true }).tap();
    await expect(groupLink(page)).toBeVisible();
  });
});

test('saved favourites and appearance persist across reloads', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const key = 'kokom.workspace.00000000-0000-4000-8000-000000000001';
    if (!localStorage.getItem(key))
      localStorage.setItem(
        key,
        JSON.stringify({
          '10000000-0000-4000-8000-000000000001': { favourite: true },
          '10000000-0000-4000-8000-000000000002': { archived: true },
        }),
      );
  });
  await page.goto('/groups');
  await expect(groupLink(page)).toBeVisible();
  await expect(page.locator('.ws-row-actions')).toHaveCount(0);
  await page.getByRole('button', { name: 'Favourites', exact: true }).click();
  await expect(groupLink(page)).toBeVisible();
  await expect(conversations(page).getByRole('link').filter({ hasText: 'Flat 4B' })).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await page.goto('/settings?tab=appearance');
  await page.getByLabel('Colour theme').selectOption('dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
  await page.getByLabel('Colour theme').selectOption('light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-appearance', 'light');
  await page.goto('/groups');
  await expect(groupLink(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Archived chats', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(groupLink(page)).toBeVisible();
  await page.getByRole('button', { name: 'Favourites', exact: true }).click();
  expect(errors).toEqual([]);
});

test('chat sends messages, restores a draft and searches loaded history', async ({ page }) => {
  await page.goto(`/groups/${id}`);
  const input = page.getByRole('textbox', { name: 'Message', exact: true });
  await input.fill('Plan for the weekend');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByText('Plan for the weekend', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose emoji' }).click();
  await page.getByPlaceholder('Search all emojis').fill('purple heart');
  await page.getByRole('gridcell', { name: /purple heart/i }).click();
  await expect(input).toHaveValue('💜');
  await input.fill('Draft to remember');
  await page.getByRole('link', { name: 'Chats', exact: true }).click();
  await groupLink(page).click();
  await expect(input).toHaveValue('Draft to remember');
  await page.getByRole('button', { name: 'Search messages', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search messages in this chat' });
  await search.fill('weekend');
  await expect(page.getByText('1 found in loaded messages', { exact: true })).toBeVisible();
  await search.fill('no matching words');
  await expect(page.getByText('0 found in loaded messages', { exact: true })).toBeVisible();
  await expect(page.getByText('Plan for the weekend', { exact: true })).toHaveCount(0);
  await search.press('Escape');
  await expect(page.getByText('Plan for the weekend', { exact: true })).toBeVisible();
  await page.reload();
  await expect(input).toHaveValue('Draft to remember');
});

test('mobile group creation and every feature destination fit the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/groups');
  await expect(conversations(page)).toBeVisible();
  await page.getByRole('link', { name: 'New group', exact: true }).click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Mobile circle');
  await page.getByRole('button', { name: 'Create Group', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
  const created = `/groups/${id}`;
  for (const [label, path] of [
    ['Members', 'members'],
    ['Expenses', 'expenses'],
    ['Events', 'events'],
    ['Media', 'photos'],
    ['Location', 'location'],
  ]) {
    await page.goto(`${created}/members`);
    await page
      .getByRole('navigation', { name: 'Group sections' })
      .getByRole('link', { name: label, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${path}$`));
    await expect(page.getByRole('main')).toBeVisible();
    expect(
      await page.evaluate(() => document.querySelector('.ws-app').scrollWidth <= innerWidth),
    ).toBe(true);
  }
});

test('group list errors are actionable and group names are rendered as text', async ({ page }) => {
  await page.goto('/groups/new');
  await page
    .getByRole('textbox', { name: 'Group name' })
    .fill('<script>window.injected=true</script>');
  await page.getByRole('button', { name: 'Create Group', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '<script>window.injected=true</script>', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
});
