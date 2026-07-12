import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripHtml, sanitizeArticleTextFields } from './sanitize-text.mjs';

test('stripHtml removes tags and scripts', () => {
  assert.equal(stripHtml('<img src=x onerror=alert(1)>hi'), 'hi');
  assert.equal(stripHtml('<script>alert(1)</script>Hello'), 'alert(1)Hello');
  assert.equal(stripHtml('  plain text  '), 'plain text');
});

test('sanitizeArticleTextFields cleans display fields', () => {
  const cleaned = sanitizeArticleTextFields({
    headline: '<b>Title</b>',
    summary: 'Safe <img src=x onerror=alert(1)> text',
    author: '<svg/onload=alert(1)>OpenAI',
    handle: '@OpenAI',
    category: 'MODELS',
    id: 1,
  });
  assert.equal(cleaned.headline, 'Title');
  assert.equal(cleaned.summary, 'Safe text');
  assert.equal(cleaned.author, 'OpenAI');
  assert.equal(cleaned.id, 1);
});
