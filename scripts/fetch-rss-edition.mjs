#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEditionWindow, isWithinEditionWindow } from './session-utils.mjs';
import { publishedAtFromTweetId } from './tweet-date-utils.mjs';
import { sanitizeXUsername } from './x-url-utils.mjs';
import {
  htmlToPlainText,
  isReplyTitle,
  isRetweetTitle,
  parseRssItems,
  stripPinnedPrefix,
  textMatchesKeywords,
} from './rss-utils.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ACCOUNTS_PATH = join(ROOT, 'data', 'category-accounts.json');
const QUERIES_PATH = join(ROOT, 'data', 'category-queries.json');
const USER_AGENT = 'Mozilla/5.0 (compatible; AetherDaily/1.0; +https://github.com/Ayycc/aether-daily)';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function loadAccountConfig() {
  return JSON.parse(readFileSync(ACCOUNTS_PATH, 'utf8'));
}

function loadQueryConfig() {
  return JSON.parse(readFileSync(QUERIES_PATH, 'utf8'));
}

async function fetchText(url, timeoutMs = 15000) {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/rss+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.8',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  const body = await response.text();
  return { ok: response.ok, status: response.status, body, contentType: response.headers.get('content-type') ?? '' };
}

function looksLikeRss(body, contentType) {
  return /<rss[\s>]/i.test(body) || /xml/i.test(contentType);
}

export async function fetchAccountRss(username, instances) {
  const handle = sanitizeXUsername(username);
  if (!handle) {
    throw new Error(`Invalid X username: ${username}`);
  }

  const errors = [];
  for (const host of instances) {
    const url = `https://${host}/${handle}/rss`;
    try {
      const result = await fetchText(url);
      if (result.ok && looksLikeRss(result.body, result.contentType)) {
        return { host, items: parseRssItems(result.body) };
      }
      errors.push(`${host} ${result.status}`);
      if (result.status === 404) {
        break;
      }
    } catch (error) {
      errors.push(`${host} ${error.message}`);
    }
  }

  throw new Error(`RSS unavailable for @${handle}: ${errors.join('; ')}`);
}

function publishedAtForItem(item) {
  if (item.pubDate) {
    const parsed = new Date(item.pubDate);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return publishedAtFromTweetId(item.tweetId);
}

function candidateFromItem(item, username, category) {
  const handle = sanitizeXUsername(username);
  const text = htmlToPlainText(item.description) || stripPinnedPrefix(item.title);
  const publishedAt = publishedAtForItem(item);

  return {
    tweetId: item.tweetId,
    publishedAt,
    headline: text.length > 90 ? `${text.slice(0, 87)}...` : text,
    subheadline: '',
    summary: text,
    author: handle,
    handle: `@${handle}`,
    timestamp: publishedAt,
    likes: 0,
    impressions: 0,
    xURL: `https://x.com/${handle}/status/${item.tweetId}`,
    xLinkType: 'post',
    category,
    isHero: false,
    fetchedAt: new Date().toISOString(),
    sourceAccount: handle,
  };
}

async function hydrateCandidate(candidate) {
  const username = sanitizeXUsername(candidate.handle);
  if (!username || !candidate.tweetId) {
    return candidate;
  }

  try {
    const result = await fetchText(`https://api.fxtwitter.com/${username}/status/${candidate.tweetId}`, 12000);
    if (!result.ok) {
      return candidate;
    }

    const payload = JSON.parse(result.body);
    const tweet = payload.tweet ?? {};
    const author = tweet.author ?? {};
    const text = String(tweet.text ?? candidate.summary).trim() || candidate.summary;
    const views = Number(tweet.views ?? 0);
    const likes = Number(tweet.likes ?? 0);

    return {
      ...candidate,
      summary: text,
      headline: text.length > 90 ? `${text.slice(0, 87)}...` : text,
      author: author.name || candidate.author,
      handle: author.screen_name ? `@${author.screen_name}` : candidate.handle,
      likes,
      impressions: views > 0 ? views : likes * 120,
      publishedAt: tweet.created_timestamp
        ? new Date(Number(tweet.created_timestamp) * 1000).toISOString()
        : candidate.publishedAt,
      xURL: tweet.url || candidate.xURL,
    };
  } catch {
    return candidate;
  }
}

function scoreCandidate(candidate) {
  if ((candidate.impressions ?? 0) > 0) {
    return candidate.impressions;
  }
  const published = new Date(candidate.publishedAt).getTime();
  return Number.isNaN(published) ? 0 : published / 1e10;
}

function isRelevant(candidate, keywords) {
  return textMatchesKeywords(`${candidate.headline} ${candidate.summary}`, keywords);
}

function selectCandidates(
  candidates,
  limit,
  usedTweetIds,
  usedAuthors,
  { allowRepeatAuthors = false, keywords = [] } = {}
) {
  const ranked = [...candidates].sort((a, b) => {
    const relevance = Number(isRelevant(b, keywords)) - Number(isRelevant(a, keywords));
    if (relevance !== 0) {
      return relevance;
    }
    return scoreCandidate(b) - scoreCandidate(a);
  });
  const selected = [];

  for (const candidate of ranked) {
    if (selected.length >= limit) {
      break;
    }
    if (!candidate.tweetId || usedTweetIds.has(candidate.tweetId)) {
      continue;
    }

    const authorKey = candidate.handle.toLowerCase();
    if (!allowRepeatAuthors && usedAuthors.has(authorKey)) {
      continue;
    }

    usedTweetIds.add(candidate.tweetId);
    usedAuthors.add(authorKey);
    selected.push(candidate);
  }

  return selected;
}

function collectFreshItems(items, username, category, window) {
  const fresh = [];
  let staleCount = 0;

  for (const item of items) {
    if (!item.tweetId || isReplyTitle(item.title) || isRetweetTitle(item.title)) {
      continue;
    }

    const candidate = candidateFromItem(item, username, category);
    if (!candidate.summary) {
      continue;
    }

    if (isWithinEditionWindow(candidate.publishedAt, window)) {
      fresh.push(candidate);
    } else {
      staleCount += 1;
    }
  }

  return { fresh, staleCount };
}

export async function fetchEditionFromRss(options = {}) {
  const now = options.now ?? new Date();
  const window = options.window ?? getEditionWindow(now);
  const accountConfig = loadAccountConfig();
  const queryConfig = loadQueryConfig();
  const perCategory = options.perCategory ?? queryConfig.articlesPerCategory ?? 5;
  const instances = accountConfig.rssInstances ?? ['nitter.cf'];
  const usedTweetIds = new Set();
  const usedAuthors = new Set();
  const articles = [];
  const stats = [];
  const overflow = [];
  let slot = 0;

  const accountCache = new Map();

  async function loadAccount(username) {
    const key = username.toLowerCase();
    if (!accountCache.has(key)) {
      accountCache.set(
        key,
        fetchAccountRss(username, instances).catch((error) => {
          console.warn(`[fetch-rss-edition] ${error.message}`);
          return { host: null, items: [] };
        })
      );
      await sleep(150);
    }
    return accountCache.get(key);
  }

  for (const [category, meta] of Object.entries(accountConfig.categories)) {
    const pool = [];
    let fetched = 0;
    let staleCount = 0;

    for (const username of meta.accounts ?? []) {
      const feed = await loadAccount(username);
      fetched += feed.items.length;
      const { fresh, staleCount: stale } = collectFreshItems(feed.items, username, category, window);
      staleCount += stale;
      pool.push(...fresh);
    }

    const hydrated = [];
    for (const candidate of pool) {
      hydrated.push(await hydrateCandidate(candidate));
      await sleep(80);
    }

    const selected = selectCandidates(hydrated, perCategory, usedTweetIds, usedAuthors, {
      keywords: meta.keywords ?? [],
    });
    if (selected.length < perCategory) {
      const extras = selectCandidates(hydrated, perCategory - selected.length, usedTweetIds, usedAuthors, {
        allowRepeatAuthors: true,
        keywords: meta.keywords ?? [],
      });
      selected.push(...extras);
    }

    overflow.push(
      ...hydrated.filter((candidate) => !usedTweetIds.has(candidate.tweetId)).map((candidate) => ({ ...candidate, category }))
    );

    stats.push({
      category,
      fetched,
      withinWindow: hydrated.length,
      staleCount,
      selected: selected.length,
      pending: selected,
      keywords: meta.keywords ?? [],
    });
  }

  for (const row of stats) {
    if (row.selected >= perCategory) {
      continue;
    }

    const keywordPool = overflow.filter(
      (candidate) =>
        !usedTweetIds.has(candidate.tweetId) && textMatchesKeywords(`${candidate.headline} ${candidate.summary}`, row.keywords)
    );
    const extras = selectCandidates(keywordPool, perCategory - row.selected, usedTweetIds, usedAuthors, {
      allowRepeatAuthors: true,
      keywords: row.keywords,
    }).map((candidate) => ({ ...candidate, category: row.category }));
    row.pending.push(...extras);
    row.selected = row.pending.length;
  }

  for (const row of stats) {
    if (row.selected < perCategory) {
      const extras = selectCandidates(
        overflow.filter((candidate) => !usedTweetIds.has(candidate.tweetId)),
        perCategory - row.selected,
        usedTweetIds,
        usedAuthors,
        { allowRepeatAuthors: true }
      ).map((candidate) => ({ ...candidate, category: row.category }));
      row.pending.push(...extras);
      row.selected = row.pending.length;
    }

    if (row.selected < perCategory) {
      console.warn(
        `[fetch-rss-edition] ${row.category}: ${row.fetched} fetched → ${row.withinWindow} within 24h → ${row.selected}/${perCategory} selected.`
      );
    }

    for (const article of row.pending) {
      articles.push({
        ...article,
        id: slot,
        category: row.category,
      });
      slot += 1;
    }
  }

  if (articles.length < Object.keys(accountConfig.categories).length * perCategory) {
    throw new Error(
      `RSS fallback found ${articles.length} fresh posts; need ${Object.keys(accountConfig.categories).length * perCategory}.`
    );
  }

  return {
    articles,
    stats: stats.map(({ pending, keywords, ...row }) => row),
    window,
  };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  fetchEditionFromRss()
    .then(({ articles, stats, window }) => {
      console.log(
        JSON.stringify(
          {
            source: 'nitter-rss',
            window,
            count: articles.length,
            stats,
            sample: articles.slice(0, 3).map((article) => ({
              headline: article.headline,
              handle: article.handle,
              publishedAt: article.publishedAt,
              impressions: article.impressions,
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
