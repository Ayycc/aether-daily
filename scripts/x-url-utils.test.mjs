import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeXUrl,
  sanitizeStoryUrl,
  isAllowedXUrl,
  isAllowedStoryUrl,
  resolveArticleXLink,
  sanitizeXUsername,
  checkXUrl,
  checkStoryUrl,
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

test('sanitizeStoryUrl allows public https sources and rejects unsafe URLs', () => {
  assert.equal(sanitizeStoryUrl('https://arxiv.org/abs/2612.45391'), 'https://arxiv.org/abs/2612.45391');
  assert.equal(sanitizeStoryUrl('https://news.ycombinator.com/item?id=1'), 'https://news.ycombinator.com/item?id=1');
  assert.equal(sanitizeStoryUrl('http://arxiv.org/abs/1'), null);
  assert.equal(sanitizeStoryUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeStoryUrl('https://localhost/secret'), null);
  assert.equal(isAllowedStoryUrl('https://openai.com/index/voyager'), true);
});

test('resolveArticleXLink keeps non-X source URLs', () => {
  const link = resolveArticleXLink({
    id: 3,
    handle: 'arXiv',
    xURL: 'https://arxiv.org/abs/2612.45391',
    xLinkType: 'source',
  });
  assert.equal(link.xURL, 'https://arxiv.org/abs/2612.45391');
  assert.equal(link.xLinkType, 'source');
});

test('checkStoryUrl rejects non-https URLs without fetching', async () => {
  const result = await checkStoryUrl('http://example.com/');
  assert.equal(result.ok, false);
  assert.match(result.error, /https/i);
});
