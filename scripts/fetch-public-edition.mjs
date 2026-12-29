#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEditionWindow, isWithinEditionWindow } from './session-utils.mjs';
import { htmlToPlainText, parseRssItems, textMatchesKeywords } from './rss-utils.mjs';
import { sanitizeStoryUrl } from './x-url-utils.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SOURCES_PATH = join(ROOT, 'data', 'public-sources.json');
const QUERIES_PATH = join(ROOT, 'data', 'category-queries.json');
const USER_AGENT = 'Mozilla/5.0 (compatible; AetherDaily/1.0; +https://github.com/Ayycc/aether-daily)';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function loadPublicSources() {
  return JSON.parse(readFileSync(SOURCES_PATH, 'utf8'));
}

function loadQueryConfig() {
  return JSON.parse(readFileSync(QUERIES_PATH, 'utf8'));
}

async function fetchText(url, timeoutMs = 20000) {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, application/json, text/xml, */*',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await response.text();
  return { ok: response.ok, status: response.status, body };
}

function toIsoDate(value) {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function httpsUrl(url) {
  if (!url) {
    return null;
  }
  const upgraded = String(url).trim().replace(/^http:\/\//i, 'https://');
  return sanitizeStoryUrl(upgraded);
}

function storyIdFor(url, fallback) {
  return fallback || url;
}

function makeCandidate({
  title,
  summary,
  url,
  publishedAt,
  author,
  handle,
  category,
  sourceName,
  score = 0,
  storyId,
}) {
  const safeUrl = httpsUrl(url);
  const cleanTitle = htmlToPlainText(title);
  const cleanSummary = htmlToPlainText(summary) || cleanTitle;
  if (!safeUrl || !cleanTitle || !publishedAt) {
    return null;
  }

  return {
    storyId: storyIdFor(safeUrl, storyId),
    publishedAt,
    headline: cleanTitle.length > 90 ? `${cleanTitle.slice(0, 87)}...` : cleanTitle,
    subheadline: '',
    summary: cleanSummary,
    author: author || sourceName,
    handle: handle || sourceName,
    timestamp: publishedAt,
    likes: 0,
    impressions: score,
    xURL: safeUrl,
    xLinkType: 'source',
    category,
    isHero: false,
    fetchedAt: new Date().toISOString(),
    sourceName,
  };
}

function assignCategory(candidate, keywordsByCategory, fallback) {
  const text = `${candidate.headline} ${candidate.summary}`;
  for (const [category, keywords] of Object.entries(keywordsByCategory)) {
    if (textMatchesKeywords(text, keywords)) {
      return category;
    }
  }
  return fallback;
}

async function fetchFeedCandidates(feed, window) {
  try {
    const result = await fetchText(feed.url);
    if (!result.ok) {
      console.warn(`[fetch-public-edition] ${feed.name} feed returned ${result.status}`);
      return [];
    }

    return parseRssItems(result.body)
      .map((item) =>
        makeCandidate({
          title: item.title,
          summary: item.description,
          url: item.link,
          publishedAt: toIsoDate(item.pubDate),
          author: feed.name,
          handle: feed.name,
          category: feed.category,
          sourceName: feed.name,
          storyId: item.guid || item.link,
        })
      )
      .filter((candidate) => candidate && isWithinEditionWindow(candidate.publishedAt, window));
  } catch (error) {
    console.warn(`[fetch-public-edition] ${feed.name} feed unavailable (${error.message})`);
    return [];
  }
}

async function fetchArxivCandidates(config, window) {
  try {
    const result = await fetchText(config.url, 30000);
    if (!result.ok) {
      console.warn(`[fetch-public-edition] arXiv API returned ${result.status}`);
      return [];
    }

    return parseRssItems(result.body)
      .map((item) =>
        makeCandidate({
          title: item.title,
          summary: item.description,
          url: item.link,
          publishedAt: toIsoDate(item.pubDate),
          author: 'arXiv',
          handle: 'arXiv',
          category: config.category,
          sourceName: 'arXiv',
          storyId: item.guid || item.link,
        })
      )
      .filter((candidate) => candidate && isWithinEditionWindow(candidate.publishedAt, window));
  } catch (error) {
    console.warn(`[fetch-public-edition] arXiv API unavailable (${error.message})`);
    return [];
  }
}

async function fetchGithubReleaseCandidates(repos, window) {
  const candidates = [];

  for (const repo of repos) {
    try {
      const result = await fetchText(`https://github.com/${repo}/releases.atom`);
      if (!result.ok) {
        console.warn(`[fetch-public-edition] GitHub releases for ${repo} returned ${result.status}`);
        continue;
      }

      const freshForRepo = parseRssItems(result.body)
        .map((item) =>
          makeCandidate({
            title: `${repo}: ${htmlToPlainText(item.title)}`,
            summary: item.description || `${repo} published ${htmlToPlainText(item.title)}.`,
            url: item.link,
            publishedAt: toIsoDate(item.pubDate),
            author: repo,
            handle: repo,
            category: 'TOOLS',
            sourceName: 'GitHub Releases',
            storyId: item.guid || item.link,
          })
        )
        .filter((candidate) => candidate && isWithinEditionWindow(candidate.publishedAt, window))
        .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

      if (freshForRepo[0]) {
        candidates.push(freshForRepo[0]);
      }
    } catch (error) {
      console.warn(`[fetch-public-edition] GitHub releases for ${repo} unavailable (${error.message})`);
    }
    await sleep(80);
  }

  return candidates;
}

async function fetchHnItem(itemUrl, id) {
  const result = await fetchText(itemUrl.replace('{id}', String(id)), 12000);
  if (!result.ok) {
    return null;
  }
  return JSON.parse(result.body);
}

async function fetchHackerNewsCandidates(config, window, aiKeywords, keywordsByCategory) {
  const ids = [];
  const seen = new Set();

  for (const endpoint of config.endpoints) {
    try {
      const result = await fetchText(endpoint);
      if (!result.ok) {
        console.warn(`[fetch-public-edition] Hacker News list ${endpoint} returned ${result.status}`);
        continue;
      }
      for (const id of JSON.parse(result.body).slice(0, config.maxIdsPerList ?? 80)) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    } catch (error) {
      console.warn(`[fetch-public-edition] Hacker News list unavailable (${error.message})`);
    }
  }

  const candidates = [];
  for (let index = 0; index < ids.length; index += 10) {
    const batch = ids.slice(index, index + 10);
    const items = await Promise.all(batch.map((id) => fetchHnItem(config.itemUrl, id).catch(() => null)));

    for (const item of items) {
      if (!item || item.type !== 'story' || item.deleted || item.dead || !item.title) {
        continue;
      }

      const publishedAt = item.time ? new Date(item.time * 1000).toISOString() : null;
      if (!publishedAt || !isWithinEditionWindow(publishedAt, window)) {
        continue;
      }

      if (!textMatchesKeywords(item.title, aiKeywords)) {
        continue;
      }

      const discussionUrl = config.discussionUrl.replace('{id}', String(item.id));
      const candidate = makeCandidate({
        title: item.title,
        summary: item.title,
        url: item.url || discussionUrl,
        publishedAt,
        author: item.by || 'Hacker News',
        handle: 'Hacker News',
        category: 'COMMUNITY',
        sourceName: 'Hacker News',
        score: item.score ?? 0,
        storyId: `hn-${item.id}`,
      });

      if (!candidate) {
        continue;
      }

      candidate.category = assignCategory(candidate, keywordsByCategory, 'COMMUNITY');
      candidate.discussionUrl = discussionUrl;
      candidates.push(candidate);
    }
  }

  return candidates;
}

function selectCandidates(candidates, limit, usedIds) {
  const ranked = [...candidates].sort((a, b) => {
    if ((b.impressions ?? 0) !== (a.impressions ?? 0)) {
      return (b.impressions ?? 0) - (a.impressions ?? 0);
    }
    return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
  });

  const selected = [];
  for (const candidate of ranked) {
    if (selected.length >= limit) {
      break;
    }
    if (usedIds.has(candidate.storyId) || usedIds.has(candidate.xURL)) {
      continue;
    }
    usedIds.add(candidate.storyId);
    usedIds.add(candidate.xURL);
    selected.push(candidate);
  }
  return selected;
}

export async function fetchEditionFromPublicSources(options = {}) {
  const now = options.now ?? new Date();
  const window = options.window ?? getEditionWindow(now);
  const sources = loadPublicSources();
  const queryConfig = loadQueryConfig();
  const perCategory = options.perCategory ?? queryConfig.articlesPerCategory ?? 5;
  const categories = Object.keys(queryConfig.categories);
  const keywordsByCategory = sources.categoryKeywords ?? {};

  const feedResults = [];
  for (const feed of sources.feeds ?? []) {
    feedResults.push(...(await fetchFeedCandidates(feed, window)));
    await sleep(80);
  }

  const arxivResults = sources.arxiv ? await fetchArxivCandidates(sources.arxiv, window) : [];
  const releaseResults = await fetchGithubReleaseCandidates(sources.githubReleases ?? [], window);
  const hnResults = sources.hackerNews
    ? await fetchHackerNewsCandidates(
        sources.hackerNews,
        window,
        sources.aiKeywords ?? [],
        keywordsByCategory
      )
    : [];

  const pool = [...feedResults, ...arxivResults, ...releaseResults, ...hnResults];
  const usedIds = new Set();
  const articles = [];
  const stats = [];
  let slot = 0;

  for (const category of categories) {
    const inCategory = pool.filter((candidate) => candidate.category === category);
    const selected = selectCandidates(inCategory, perCategory, usedIds);

    if (selected.length < perCategory) {
      const keyworded = pool.filter((candidate) =>
        textMatchesKeywords(`${candidate.headline} ${candidate.summary}`, keywordsByCategory[category] ?? [])
      );
      selected.push(...selectCandidates(keyworded, perCategory - selected.length, usedIds));
    }

    if (selected.length < perCategory) {
      selected.push(...selectCandidates(pool, perCategory - selected.length, usedIds));
    }

    stats.push({
      category,
      fetched: pool.length,
      withinWindow: inCategory.length,
      selected: selected.length,
    });

    if (selected.length < perCategory) {
      console.warn(
        `[fetch-public-edition] ${category}: ${selected.length}/${perCategory} selected from public sources.`
      );
    }

    for (const article of selected) {
      articles.push({
        ...article,
        id: slot,
        category,
      });
      slot += 1;
    }
  }

  const needed = categories.length * perCategory;
  if (articles.length < needed) {
    throw new Error(`Public sources found ${articles.length} fresh stories; need ${needed}.`);
  }

  return { articles, stats, window };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  fetchEditionFromPublicSources()
    .then(({ articles, stats, window }) => {
      console.log(
        JSON.stringify(
          {
            source: 'public-feeds',
            window,
            count: articles.length,
            stats,
            sources: [...new Set(articles.map((article) => article.sourceName))],
            sample: articles.slice(0, 5).map((article) => ({
              headline: article.headline,
              sourceName: article.sourceName,
              url: article.xURL,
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
