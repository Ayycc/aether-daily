---
name: loop
description: Build Aether Daily's 24-hour X edition by searching top impression posts across 5 categories. Use when the user runs /loop or asks for daily article refresh from X at midnight.
disable-model-invocation: true
metadata:
  schedule: "0 0 * * *"
  timezone: UTC
---

# /loop — Daily X Edition

Every 24 hours, publish a **new session** of Aether Daily: 25 articles (5 per category) from the **last 24 hours**. Use the official X API when `X_BEARER_TOKEN` is set; otherwise use official public feeds and APIs.

## When to Use

- User runs `/loop`
- User asks for daily X search by category
- GitHub Actions or local daemon should publish a new edition at midnight

## Quick Start

```bash
# Publish today's edition (X API when X_BEARER_TOKEN is set, otherwise official public sources)
node scripts/refresh-articles.mjs --allow-fallback

# Force rebuild even if today's session exists
node scripts/refresh-articles.mjs --force --allow-fallback

# Validate shape, freshness, and links
node scripts/verify-edition.mjs --require-fresh
node scripts/check-x-urls.mjs
```

Local midnight daemon:

```bash
bash .cursor/skills/loop/scripts/run-loop.sh start
```

## Freshness rule (24 hours)

Articles must have `publishedAt` within the current edition window:

- **Session mode** (default): `[sessionStartedAt, now]` for today's session
- **Rolling mode**: `[now - maxAgeHours, now]` (configure in `data/category-queries.json`)

Posts older than 24 hours are **excluded at fetch time** and **rejected by verification**. Tweet post dates are derived from X `created_at` when available, or from the tweet ID snowflake timestamp — never stamped to "now".

The pipeline never backfills stale posts to fill a category.

## What Each 24h Session Does

1. Computes `sessionId` (YYYY-MM-DD in `LOOP_TIMEZONE`, default UTC)
2. Skips if that session is already published (use `--force` to override)
3. Archives the previous session to `data/sessions/{sessionId}.json`
4. Searches X for each category with `start_time` / `end_time` window bounds
5. Filters out tweets with `created_at` older than the edition window
6. Ranks remaining posts by `public_metrics.impression_count`
7. Selects top **5 posts per category** (25 total), deduped by tweet and author
8. Stores `publishedAt` on every article (from X `created_at`)
9. Enriches headlines/subheadlines via `scripts/enrich-articles.mjs`
10. Sets the hero to the highest-impression story globally
11. Writes `data/articles.json` and appends to `loop/state.md`

## Category Queries

Configured in `data/category-queries.json`:

- `maxAgeHours`: 24
- `windowMode`: `session` or `rolling`
- MODELS, TOOLS, RESEARCH, AGENTS, COMMUNITY

## Agent Workflow

When `/loop` is invoked:

1. Ensure `X_BEARER_TOKEN` is set for live X data (use `--allow-fallback` locally only)
2. Run `node scripts/refresh-articles.mjs --force --allow-fallback`
3. Run `node scripts/verify-edition.mjs --require-fresh` — must pass
4. Confirm every article has `publishedAt` within the edition window
5. Confirm logs show stale posts filtered (e.g. `47 fetched → 12 within 24h → 5 selected`)
6. Run `node scripts/check-x-urls.mjs` to verify each story URL
7. Commit `data/articles.json`, `data/sessions/*`, and `loop/state.md`
8. Push so the PWA loads the new session on next visit

## Verification

```bash
node scripts/refresh-articles.mjs --force --allow-fallback
node scripts/verify-edition.mjs --require-fresh
node -e "const f=require('./data/articles.json'); console.log(f.sessionId, f.edition, f.source, f.articles.map(a=>a.publishedAt).slice(0,3))"
```

Expected: today's `sessionId`, 25 articles, all `publishedAt` within 24h, exactly one hero.

## Production Schedule

GitHub Actions runs at **00:00 UTC** via `.github/workflows/daily-article-refresh.yml`.

`X_BEARER_TOKEN` is optional. When it is missing or the X API cannot fill an edition, production uses the keyless public-source fallback in `scripts/fetch-public-edition.mjs`. Seed data is not used for live editions.

## User Experience

When a user opens Aether Daily after a new session:

- Masthead shows the session date and edition number
- A **NEW EDITION** badge appears on first visit each session
- An **EDITION EXPIRED** banner shows after `sessionExpiresAt`
- Category pages sort stories by impressions
- Hero story is the highest-impression post from the last 24 hours
