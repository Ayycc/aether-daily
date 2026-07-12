#!/usr/bin/env node

/** Strip HTML tags and decode common entities so stored feed fields are plain text. */
export function stripHtml(value) {
  if (value == null) {
    return '';
  }

  return String(value)
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeArticleTextFields(article) {
  return {
    ...article,
    headline: stripHtml(article.headline),
    subheadline: stripHtml(article.subheadline),
    summary: stripHtml(article.summary),
    author: stripHtml(article.author),
    handle: stripHtml(article.handle),
    category: stripHtml(article.category),
    timestamp: stripHtml(article.timestamp),
  };
}
