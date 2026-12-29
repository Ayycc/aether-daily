#!/usr/bin/env node

import { formatImpressions } from './fetch-x-edition.mjs';
import { resolvePublishedAt } from './tweet-date-utils.mjs';
import { sanitizeArticleTextFields, stripHtml } from './sanitize-text.mjs';

function firstSentence(text) {
  const match = text.match(/^[^.!?]+[.!?]?/);
  return match?.[0]?.trim() ?? text;
}

export function enrichArticle(article) {
  const cleaned = sanitizeArticleTextFields(article);
  const summary = cleaned.summary?.trim() ?? '';
  const sentence = firstSentence(summary);
  const headline =
    cleaned.headline && cleaned.headline !== summary
      ? cleaned.headline
      : sentence.length > 90
        ? `${sentence.slice(0, 87)}...`
        : sentence;

  const impressions = cleaned.impressions ?? 0;
  const publishedAt = resolvePublishedAt(cleaned);
  const category = stripHtml(cleaned.category);
  const sourceName = stripHtml(cleaned.sourceName);
  const engagementLabel =
    sourceName === 'Hacker News'
      ? `${formatImpressions(impressions)} points on Hacker News`
      : sourceName
        ? sourceName
        : `${formatImpressions(impressions)} views on X`;

  return {
    ...cleaned,
    headline: stripHtml(headline),
    subheadline:
      stripHtml(cleaned.subheadline) ||
      `${engagementLabel} • ${category}`,
    summary: stripHtml(summary),
    publishedAt: publishedAt ?? cleaned.publishedAt ?? null,
  };
}

export function enrichArticles(articles) {
  return articles.map(enrichArticle);
}
