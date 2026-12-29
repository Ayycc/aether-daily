#!/usr/bin/env node

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEditionWindow, isWithinEditionWindow } from './session-utils.mjs';
import { resolvePublishedAt, tweetIdFromUrl } from './tweet-date-utils.mjs';
import { stripHtml } from './sanitize-text.mjs';
import { sanitizeXUsername } from './x-url-utils.mjs';
import { fetchEditionFromPublicSources } from './fetch-public-edition.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const QUERIES_PATH = join(ROOT, 'data', 'category-queries.json');
const SEED_PATH = join(ROOT, 'data', 'seed-articles.json');
const FEED_PATH = join(ROOT, 'data', 'articles.json');

const TIME_SLOTS = ['6:10 AM', '8:45 AM', '10:20 AM', '12:55 PM', '2:14 PM', '4:30 PM', '7:05 PM', '9:30 PM'];
const SEARCH_BASE = 'https://api.x.com/2/tweets/search/recent';

export function loadCategoryConfig() {
  return JSON.parse(readFileSync(QUERIES_PATH, 'utf8'));
}

export function formatTimestamp(date, slotIndex) {
  return (
    date.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }) + ` • ${TIME_SLOTS[slotIndex % TIME_SLOTS.length]}`
  );
}

export function formatImpressions(value) {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}k`;
  }
  return value.toLocaleString();
}

function tweetScore(metrics) {
  const impressions = metrics.impression_count ?? 0;
  const likes = metrics.like_count ?? 0;
  const retweets = metrics.retweet_count ?? 0;
  const replies = metrics.reply_count ?? 0;

  if (impressions > 0) {
    return impressions;
  }

  return likes * 120 + retweets * 200 + replies * 40;
}

function cleanTweetText(text) {
  return stripHtml(text);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function searchRecent(query, token, startTime, endTime) {
  const params = new URLSearchParams({
    query,
    max_results: '100',
    'tweet.fields': 'created_at,public_metrics,author_id',
    expansions: 'author_id',
    'user.fields': 'username,name,verified',
  });

  if (startTime) {
    params.set('start_time', startTime);
  }
  if (endTime) {
    params.set('end_time', endTime);
  }

  const response = await fetch(`${SEARCH_BASE}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`X API search failed (${response.status}): ${body.slice(0, 200)}`);
  }

  return response.json();
}

function mapTweetToCandidate(tweet, users, category) {
  const author = users.get(tweet.author_id) ?? { name: 'X User', username: 'unknown' };
  const metrics = tweet.public_metrics ?? {};
  const text = cleanTweetText(tweet.text);
  const publishedAt = tweet.created_at;
  const createdAt = new Date(publishedAt);
  const impressions = metrics.impression_count ?? tweetScore(metrics);
  const username = sanitizeXUsername(author.username) ?? 'unknown';
  const authorName = stripHtml(author.name) || 'X User';

  return {
    tweetId: tweet.id,
    publishedAt,
    headline: text.length > 90 ? `${text.slice(0, 87)}...` : text,
    subheadline: '',
    summary: text,
    author: authorName,
    handle: `@${username}`,
    timestamp: formatTimestamp(createdAt, 0),
    likes: metrics.like_count ?? 0,
    impressions,
    xURL: `https://x.com/${username}/status/${tweet.id}`,
    xLinkType: 'post',
    category,
    isHero: false,
    fetchedAt: new Date().toISOString(),
  };
}

function filterFreshCandidates(candidates, window) {
  const fresh = [];
  let staleCount = 0;

  for (const candidate of candidates) {
    if (isWithinEditionWindow(candidate.publishedAt, window)) {
      fresh.push(candidate);
    } else {
      staleCount += 1;
    }
  }

  return { fresh, staleCount };
}

function pickTopCandidates(candidates, limit, usedTweetIds, usedAuthors) {
  const ranked = [...candidates].sort((a, b) => b.impressions - a.impressions);
  const selected = [];

  for (const candidate of ranked) {
    if (selected.length >= limit) {
      break;
    }

    const authorKey = candidate.handle.toLowerCase();
    if (candidate.tweetId && usedTweetIds.has(candidate.tweetId)) {
      continue;
    }
    if (usedAuthors.has(authorKey)) {
      continue;
    }

    if (candidate.tweetId) {
      usedTweetIds.add(candidate.tweetId);
    }
    usedAuthors.add(authorKey);
    selected.push(candidate);
  }

  return selected;
}

export async function fetchCategoryArticles(
  category,
  query,
  token,
  window,
  limit,
  usedTweetIds,
  usedAuthors
) {
  const payload = await searchRecent(query, token, window.startIso, window.endIso);
  const users = new Map((payload.includes?.users ?? []).map((user) => [user.id, user]));
  const candidates = (payload.data ?? []).map((tweet) => mapTweetToCandidate(tweet, users, category));
  const { fresh, staleCount } = filterFreshCandidates(candidates, window);
  const selected = pickTopCandidates(fresh, limit, usedTweetIds, usedAuthors);

  return {
    selected,
    fetched: candidates.length,
    withinWindow: fresh.length,
    staleCount,
  };
}

export async function fetchEditionFromX(options = {}) {
  const token = process.env.X_BEARER_TOKEN;
  if (!token) {
    throw new Error('X_BEARER_TOKEN is required for live X edition fetch.');
  }

  const now = options.now ?? new Date();
  const window = options.window ?? getEditionWindow(now);
  const config = loadCategoryConfig();
  const perCategory = options.perCategory ?? config.articlesPerCategory ?? 5;
  const usedTweetIds = new Set();
  const usedAuthors = new Set();
  const articles = [];
  const stats = [];
  let slot = 0;

  for (const [category, meta] of Object.entries(config.categories)) {
    const result = await fetchCategoryArticles(
      category,
      meta.query,
      token,
      window,
      perCategory,
      usedTweetIds,
      usedAuthors
    );

    stats.push({
      category,
      fetched: result.fetched,
      withinWindow: result.withinWindow,
      staleCount: result.staleCount,
      selected: result.selected.length,
    });

    if (result.selected.length < perCategory) {
      console.warn(
        `[fetch-x-edition] ${category}: ${result.fetched} fetched → ${result.withinWindow} within 24h → ${result.selected.length}/${perCategory} selected.`
      );
    }

    for (const article of result.selected) {
      const publishedDate = new Date(article.publishedAt);
      articles.push({
        ...article,
        id: slot,
        timestamp: formatTimestamp(publishedDate, slot),
      });
      slot += 1;
    }

    await sleep(1200);
  }

  if (articles.length === 0) {
    throw new Error('X API returned no articles within the 24-hour window.');
  }

  return { articles, stats, window };
}

function loadSeedArticles() {
  if (existsSync(SEED_PATH)) {
    const seed = JSON.parse(readFileSync(SEED_PATH, 'utf8'));
    return seed.articles ?? seed;
  }

  if (existsSync(FEED_PATH)) {
    const feed = JSON.parse(readFileSync(FEED_PATH, 'utf8'));
    return feed.articles ?? [];
  }

  return [];
}

export function buildFallbackEdition(now = new Date(), window = getEditionWindow(now)) {
  const config = loadCategoryConfig();
  const perCategory = config.articlesPerCategory ?? 5;
  const seed = loadSeedArticles();
  const usedTweetIds = new Set();
  const articles = [];
  const stats = [];
  let slot = 0;

  for (const category of Object.keys(config.categories)) {
    const usedAuthors = new Set();
    const pool = seed
      .filter((article) => article.category === category)
      .map((article, index) => {
        const tweetId =
          article.tweetId ??
          (article.xLinkType === 'post' ? tweetIdFromUrl(article.xURL) : null) ??
          (article.xURL?.includes('/status/') ? tweetIdFromUrl(article.xURL) : `${category}-seed-${index}`);
        const publishedAt = resolvePublishedAt({ ...article, tweetId });
        const publishedDate = publishedAt ? new Date(publishedAt) : null;

        return {
          ...article,
          tweetId: typeof tweetId === 'string' && /^\d+$/.test(tweetId) ? tweetId : article.tweetId,
          publishedAt,
          impressions: article.impressions ?? (article.likes ?? 0) * 150,
          xLinkType: article.xLinkType ?? 'post',
          fetchedAt: now.toISOString(),
          timestamp: publishedDate ? formatTimestamp(publishedDate, slot) : article.timestamp ?? 'Date unknown',
        };
      });

    const { fresh, staleCount } = filterFreshCandidates(pool, window);
    const selected = pickTopCandidates(fresh, perCategory, usedTweetIds, usedAuthors);

    stats.push({
      category,
      fetched: pool.length,
      withinWindow: fresh.length,
      staleCount,
      selected: selected.length,
    });

    if (selected.length < perCategory) {
      console.warn(
        `[fetch-x-edition] ${category} fallback: ${pool.length} seed → ${fresh.length} within window → ${selected.length}/${perCategory} selected (${staleCount} stale/excluded).`
      );
    }

    for (const article of selected) {
      const publishedDate = new Date(article.publishedAt);
      articles.push({
        ...article,
        id: slot,
        timestamp: formatTimestamp(publishedDate, slot),
      });
      slot += 1;
    }
  }

  if (articles.length === 0) {
    throw new Error(
      'No seed articles fall within the edition window. Set X_BEARER_TOKEN for live X search or use --no-require-fresh for dev only.'
    );
  }

  return { articles, stats, window };
}

function expectedArticleCount() {
  const config = loadCategoryConfig();
  return Object.keys(config.categories).length * (config.articlesPerCategory ?? 5);
}

export async function fetchEdition(options = {}) {
  const allowFallback = options.allowFallback ?? false;
  const allowSeedFallback = options.allowSeedFallback ?? false;
  const now = options.now ?? new Date();
  const window = options.window ?? getEditionWindow(now);
  const needed = expectedArticleCount();

  if (process.env.X_BEARER_TOKEN) {
    try {
      const result = await fetchEditionFromX({ ...options, now, window });
      if (result.articles.length >= needed) {
        return { ...result, source: 'x-api' };
      }
      const incomplete = `X API returned ${result.articles.length}/${needed} articles.`;
      if (!allowFallback) {
        throw new Error(incomplete);
      }
      console.warn(`[fetch-x-edition] ${incomplete} Using keyless public-source fallback.`);
    } catch (error) {
      if (!allowFallback) {
        throw error;
      }
      console.warn(`[fetch-x-edition] Live X API unavailable (${error.message}). Using keyless public-source fallback.`);
    }
  } else if (!allowFallback) {
    throw new Error('X_BEARER_TOKEN is required for live X edition fetch.');
  } else {
    console.warn('[fetch-x-edition] X_BEARER_TOKEN is not set. Using keyless public-source fallback.');
  }

  try {
    const publicEdition = await fetchEditionFromPublicSources({ ...options, now, window });
    return { ...publicEdition, source: 'public-feeds' };
  } catch (error) {
    if (!allowSeedFallback) {
      throw error;
    }
    console.warn(`[fetch-x-edition] Public-source fallback unavailable (${error.message}). Using seed fallback.`);
  }

  const fallback = buildFallbackEdition(now, window);
  return { ...fallback, source: 'seed-fallback' };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  fetchEdition({ allowFallback: true })
    .then(({ articles, source, stats, window }) => {
      console.log(
        JSON.stringify(
          {
            source,
            window,
            count: articles.length,
            stats,
            sample: articles.slice(0, 2).map((article) => ({
              headline: article.headline,
              publishedAt: article.publishedAt,
            })),
          },
          null,
          2
        )
      );
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
