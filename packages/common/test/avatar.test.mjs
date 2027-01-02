import test from 'node:test';
import assert from 'node:assert/strict';
import { isAvatarImage } from '../src/avatar.ts';
const picture =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRj0AAAAASUVORK5CYII=';
test('avatars accept bounded raster data and reject external links, SVG, and spoofed formats', () => {
  assert.equal(isAvatarImage(picture), true);
  for (const value of [
    'https://example.com/picture.jpg',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:image/png;base64,PHNjcmlwdD4=',
    picture + 'A'.repeat(32000),
  ])
    assert.equal(isAvatarImage(value), false);
});
