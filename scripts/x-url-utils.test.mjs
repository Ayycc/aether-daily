import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeXUrl,
  isAllowedXUrl,
  resolveArticleXLink,
  sanitizeXUsername,
  checkXUrl,
} from './x-url-utils.mjs';

test('sanitizeXUrl allows only https x.com / twitter.com', () => {
  assert.equal(sanitizeXUrl('https://x.com/OpenAI/status/1'), 'https://x.com/OpenAI/status/1');
  assert.equal(sanitizeXUrl('https://twitter.com/OpenAI'), 'https://twitter.com/OpenAI');
  assert.equal(sanitizeXUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeXUrl('https://evil.com/x.com'), null);
  assert.equal(sanitizeXUrl('http://x.com/OpenAI'), null);
  assert.equal(sanitizeXUrl('https://x.com.evil.com/'), null);
});

test('sanitizeXUsername rejects injection', () => {
  assert.equal(sanitizeXUsername('@OpenAI'), 'OpenAI');
  assert.equal(sanitizeXUsername('foo"><img'), null);
  assert.equal(sanitizeXUsername('../etc'), null);
});

test('resolveArticleXLink never returns non-allowlisted URLs', () => {
  const link = resolveArticleXLink({
    id: 99,
    handle: '@OpenAI',
    xURL: 'javascript:alert(1)',
    xLinkType: 'post',
  });
  assert.ok(isAllowedXUrl(link.xURL));
  assert.match(link.xURL, /^https:\/\/x\.com\//);
});

test('checkXUrl rejects non-allowlisted hosts without fetching', async () => {
  const result = await checkXUrl('https://example.com/');
  assert.equal(result.ok, false);
  assert.match(result.error, /allowlisted/i);
});
