#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCategoryConfig } from './fetch-x-edition.mjs';
import { getEditionWindow, isWithinEditionWindow, sessionIdForNow } from './session-utils.mjs';
import { resolvePublishedAt } from './tweet-date-utils.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FEED_PATH = join(__dirname, '..', 'data', 'articles.json');

export function verifyEdition(feed, options = {}) {
  const errors = [];
  const config = loadCategoryConfig();
  const expectedPerCategory = config.articlesPerCategory ?? 5;
  const categories = Object.keys(config.categories);
  const expectedTotal = categories.length * expectedPerCategory;
  const articles = feed.articles ?? [];
  const referenceDate = feed.lastRefreshed ? new Date(feed.lastRefreshed) : new Date();
  const window = options.window ?? getEditionWindow(referenceDate, feed.timezone);

  if (articles.length !== expectedTotal) {
    errors.push(`Expected ${expectedTotal} articles, found ${articles.length}.`);
  }

  const heroes = articles.filter((article) => article.isHero);
  if (heroes.length !== 1) {
    errors.push(`Expected exactly 1 hero, found ${heroes.length}.`);
  }

  for (const category of categories) {
    const inCategory = articles.filter((article) => article.category === category);
    if (inCategory.length !== expectedPerCategory) {
      errors.push(`Category ${category} has ${inCategory.length}/${expectedPerCategory} articles.`);
    }
  }

  const tweetIds = new Set();
  for (const article of articles) {
    if (!article.headline || !article.summary || !article.xURL) {
      errors.push(`Article ${article.id} is missing required fields.`);
    }

    if ((feed.source === 'x-api' || feed.source === 'nitter-rss') && article.xLinkType !== 'post') {
      errors.push(`Article ${article.id} must link to a post when source is ${feed.source}.`);
    }

    if (options.requireFresh) {
      const publishedAt = resolvePublishedAt(article);
      if (!publishedAt) {
        errors.push(`Article ${article.id} is missing a verifiable publishedAt (no date or tweet ID).`);
      } else if (!isWithinEditionWindow(publishedAt, window)) {
        errors.push(
          `Article ${article.id} publishedAt ${publishedAt} is outside the ${window.maxAgeHours}h window (${window.startIso} – ${window.endIso}).`
        );
      }
    }

    if (article.tweetId) {
      if (tweetIds.has(article.tweetId)) {
        errors.push(`Duplicate tweetId ${article.tweetId}.`);
      }
      tweetIds.add(article.tweetId);
    }
  }

  if (options.requireTodaySession && feed.sessionId !== sessionIdForNow()) {
    errors.push(`sessionId ${feed.sessionId} does not match today (${sessionIdForNow()}).`);
  }

  return {
    ok: errors.length === 0,
    errors,
    window,
  };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  const feed = JSON.parse(readFileSync(FEED_PATH, 'utf8'));
  const result = verifyEdition(feed, {
    requireTodaySession: process.argv.includes('--today'),
    requireFresh: process.argv.includes('--require-fresh'),
  });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
