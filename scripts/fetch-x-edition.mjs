#!/usr/bin/env node

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hoursAgoIso } from './session-utils.mjs';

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
  return text.replace(/\s+/g, ' ').trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function searchRecent(query, token, startTime) {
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
  const createdAt = new Date(tweet.created_at);
  const impressions = metrics.impression_count ?? tweetScore(metrics);

  return {
    tweetId: tweet.id,
    headline: text.length > 90 ? `${text.slice(0, 87)}...` : text,
    subheadline: '',
    summary: text,
    author: author.name,
    handle: `@${author.username}`,
    timestamp: formatTimestamp(createdAt, 0),
    likes: metrics.like_count ?? 0,
    impressions,
    xURL: `https://x.com/${author.username}/status/${tweet.id}`,
    xLinkType: 'post',
    category,
    isHero: false,
    fetchedAt: new Date().toISOString(),
  };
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

export async function fetchCategoryArticles(category, query, token, startTime, limit, usedTweetIds, usedAuthors) {
  const payload = await searchRecent(query, token, startTime);
  const users = new Map((payload.includes?.users ?? []).map((user) => [user.id, user]));
  const candidates = (payload.data ?? []).map((tweet) => mapTweetToCandidate(tweet, users, category));
  return pickTopCandidates(candidates, limit, usedTweetIds, usedAuthors);
}

export async function fetchEditionFromX(options = {}) {
  const token = process.env.X_BEARER_TOKEN;
  if (!token) {
    throw new Error('X_BEARER_TOKEN is required for live X edition fetch.');
  }

  const config = loadCategoryConfig();
  const perCategory = options.perCategory ?? config.articlesPerCategory ?? 5;
  const startTime = options.startTime ?? hoursAgoIso(24);
  const usedTweetIds = new Set();
  const usedAuthors = new Set();
  const articles = [];
  let slot = 0;

  for (const [category, meta] of Object.entries(config.categories)) {
    const selected = await fetchCategoryArticles(
      category,
      meta.query,
      token,
      startTime,
      perCategory,
      usedTweetIds,
      usedAuthors
    );

    if (selected.length < perCategory) {
      console.warn(`[fetch-x-edition] Only found ${selected.length}/${perCategory} posts for ${category}.`);
    }

    for (const article of selected) {
      articles.push({
        ...article,
        id: slot,
        timestamp: formatTimestamp(new Date(), slot),
      });
      slot += 1;
    }

    await sleep(1200);
  }

  if (articles.length === 0) {
    throw new Error('X API returned no articles for this edition.');
  }

  return articles;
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

export function buildFallbackEdition(now = new Date()) {
  const config = loadCategoryConfig();
  const perCategory = config.articlesPerCategory ?? 5;
  const seed = loadSeedArticles();
  const usedTweetIds = new Set();
  const articles = [];
  let slot = 0;

  for (const category of Object.keys(config.categories)) {
    const usedAuthors = new Set();
    const pool = seed
      .filter((article) => article.category === category)
      .map((article, index) => ({
        ...article,
        impressions: article.impressions ?? (article.likes ?? 0) * 150,
        xLinkType: article.xLinkType ?? 'post',
        fetchedAt: now.toISOString(),
        tweetId: article.tweetId ?? (article.xLinkType === 'post' ? article.xURL?.split('/').pop() : `${category}-seed-${index}`),
      }));

    const selected = pickTopCandidates(pool, perCategory, usedTweetIds, usedAuthors);

    for (const article of selected) {
      articles.push({
        ...article,
        id: slot,
        timestamp: formatTimestamp(now, slot),
      });
      slot += 1;
    }
  }

  if (articles.length === 0) {
    throw new Error('No seed articles available for fallback edition.');
  }

  return articles;
}

export async function fetchEdition(options = {}) {
  const allowFallback = options.allowFallback ?? false;

  if (process.env.X_BEARER_TOKEN) {
    try {
      const articles = await fetchEditionFromX(options);
      return { articles, source: 'x-api' };
    } catch (error) {
      if (!allowFallback) {
        throw error;
      }
      console.warn(`[fetch-x-edition] Live fetch unavailable (${error.message}). Using seed fallback.`);
    }
  } else if (!allowFallback) {
    throw new Error('X_BEARER_TOKEN is required for live X edition fetch.');
  }

  return {
    articles: buildFallbackEdition(),
    source: 'seed-fallback',
  };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  fetchEdition({ allowFallback: true })
    .then(({ articles, source }) => {
      console.log(JSON.stringify({ source, count: articles.length, sample: articles.slice(0, 2) }, null, 2));
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
