#!/usr/bin/env node

import { formatImpressions } from './fetch-x-edition.mjs';

function firstSentence(text) {
  const match = text.match(/^[^.!?]+[.!?]?/);
  return match?.[0]?.trim() ?? text;
}

export function enrichArticle(article) {
  const summary = article.summary?.trim() ?? '';
  const sentence = firstSentence(summary);
  const headline =
    article.headline && article.headline !== summary
      ? article.headline
      : sentence.length > 90
        ? `${sentence.slice(0, 87)}...`
        : sentence;

  const impressions = article.impressions ?? 0;

  return {
    ...article,
    headline,
    subheadline:
      article.subheadline?.trim() ||
      `${formatImpressions(impressions)} views on X • ${article.category}`,
    summary,
  };
}

export function enrichArticles(articles) {
  return articles.map(enrichArticle);
}
