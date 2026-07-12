#!/usr/bin/env node

import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchEdition, formatTimestamp } from './fetch-x-edition.mjs';
import { enrichArticles } from './enrich-articles.mjs';
import { verifyEdition } from './verify-edition.mjs';
import { archiveSession } from './archive-session.mjs';
import { getEditionWindow, getSessionMeta } from './session-utils.mjs';
import { resolveArticleXLink } from './x-url-utils.mjs';
import { resolvePublishedAt } from './tweet-date-utils.mjs';
import { sanitizeArticleTextFields } from './sanitize-text.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DATA_PATH = join(ROOT, 'data', 'articles.json');
const STATE_PATH = join(ROOT, 'loop', 'state.md');

function parseArgs(argv) {
  const allowFallbackFlag = argv.includes('--allow-fallback');
  const hasExplicitFallback = argv.some((arg) => arg === '--allow-fallback' || arg === '--no-fallback');

  return {
    force: argv.includes('--force'),
    dryRun: argv.includes('--dry-run'),
    allowFallback: allowFallbackFlag || (!process.env.X_BEARER_TOKEN && !argv.includes('--no-fallback')),
    requireFresh: !argv.includes('--no-require-fresh'),
  };
}

function appendState(message) {
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  appendFileSync(STATE_PATH, `${message}\n`, 'utf8');
}

function loadFeed() {
  if (!existsSync(DATA_PATH)) {
    return { edition: 0, articles: [] };
  }
  return JSON.parse(readFileSync(DATA_PATH, 'utf8'));
}

function saveFeed(feed) {
  writeFileSync(DATA_PATH, `${JSON.stringify(feed, null, 2)}\n`, 'utf8');
}

function pickHero(articles) {
  return [...articles].sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0))[0];
}

function sanitizeArticles(articles) {
  return articles.map((article) => {
    const cleaned = sanitizeArticleTextFields(article);
    const link = resolveArticleXLink(cleaned);
    return {
      ...cleaned,
      xURL: link.xURL,
      xLinkType: link.xLinkType,
    };
  });
}

function formatCategoryStats(stats) {
  if (!stats?.length) {
    return '';
  }

  return stats
    .map(
      (row) =>
        `${row.category}: ${row.fetched} fetched → ${row.withinWindow} within 24h → ${row.selected} selected`
    )
    .join('; ');
}

export async function refreshArticles(options = {}) {
  const { force = false, dryRun = false, allowFallback = false, requireFresh = true } = options;
  const now = new Date();
  const window = getEditionWindow(now);
  const sessionMeta = getSessionMeta(now);
  const feed = loadFeed();

  if (!force && feed.sessionId === sessionMeta.sessionId) {
    const message = `[${now.toISOString()}] Skipped refresh — session ${sessionMeta.sessionId} already published.`;
    console.log(message);
    return { changed: false, feed, message };
  }

  const editionResult = await fetchEdition({ allowFallback, now, window });
  let articles = editionResult.articles;
  const source = editionResult.source;

  articles = enrichArticles(articles);
  articles = articles.map((article, slot) => {
    const publishedAt = resolvePublishedAt(article);
    const publishedDate = publishedAt ? new Date(publishedAt) : null;
    return {
      ...article,
      publishedAt,
      timestamp: publishedDate ? formatTimestamp(publishedDate, slot) : article.timestamp,
    };
  });
  articles = sanitizeArticles(articles);

  const hero = pickHero(articles);
  articles = articles.map((article) => ({
    ...article,
    isHero: article.id === hero.id,
  }));

  const nextFeed = {
    edition: (feed.edition ?? 0) + 1,
    ...sessionMeta,
    source,
    lastRefreshed: now.toISOString(),
    editionWindow: {
      startIso: window.startIso,
      endIso: window.endIso,
      maxAgeHours: window.maxAgeHours,
      windowMode: window.windowMode,
    },
    articles,
  };

  const verification = verifyEdition(nextFeed, {
    requireFresh,
    window,
  });
  if (!verification.ok) {
    throw new Error(`Edition verification failed: ${verification.errors.join('; ')}`);
  }

  const statsLine = formatCategoryStats(editionResult.stats);
  const message = `[${now.toISOString()}] Published session ${nextFeed.sessionId} edition ${nextFeed.edition} (${source}). Hero: "${hero.headline}" (${hero.impressions ?? 0} views, ${hero.category}).${statsLine ? ` ${statsLine}.` : ''}`;

  if (!dryRun) {
    if (feed.sessionId && feed.sessionId !== nextFeed.sessionId && feed.articles?.length) {
      const archivePath = archiveSession(feed);
      console.log(`Archived previous session to ${archivePath}`);
    }
    saveFeed(nextFeed);
    appendState(message);
  }

  console.log(message);
  return { changed: true, feed: nextFeed, message };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  const args = parseArgs(process.argv.slice(2));
  refreshArticles(args).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
