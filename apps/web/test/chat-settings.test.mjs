import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bubbleText,
  chatThemeStyle,
  defaultChatSettings,
  parseChatSettings,
  wallpaperUrl,
} from '../src/workspace/chat-settings.ts';

test('theme preferences discard unknown colours, wallpapers and unsafe URLs', () => {
  for (const raw of ['null', '[]', 'broken', '42'])
    assert.deepEqual(parseChatSettings(raw), defaultChatSettings);
  const parsed = parseChatSettings(
    JSON.stringify({
      color: 'red; color: transparent',
      wallpaper: 'url(invalid)',
      customUrl: 'javascript:alert(1)',
      hidePreviews: 'yes',
      callAlerts: 'false',
      themeApplied: true,
    }),
  );
  assert.equal(parsed.color, 'slate');
  assert.equal(parsed.wallpaper, 'clean');
  assert.equal(parsed.customUrl, '');
  assert.equal(parsed.hidePreviews, false);
  assert.equal(parsed.callAlerts, true);
  for (const url of [
    'http://example.com/image.jpg',
    'data:image/svg+xml,x',
    'https://user:password@example.com/x',
    'https://example.com/\nimage',
  ])
    assert.equal(wallpaperUrl(url), null);
  assert.equal(wallpaperUrl('https://example.com/image.jpg'), 'https://example.com/image.jpg');
});
test('reset preserves base styling and applied themes choose readable bubble text', () => {
  assert.deepEqual(chatThemeStyle(defaultChatSettings), {});
  assert.equal(bubbleText('#536795'), '#ffffff');
  assert.equal(bubbleText('#f59e0b'), '#15131b');
  const style = chatThemeStyle({
    ...defaultChatSettings,
    themeApplied: true,
    color: 'amber',
    wallpaper: 'grid',
  });
  assert.equal(style['--ws-sent'], '#f59e0b');
  assert.equal(style['--ws-sent-text'], '#15131b');
  assert.match(style['--chat-wallpaper-light'], /radial-gradient/);
});
