---
name: loop
description: Build Aether Daily's 24-hour X edition by searching top impression posts across 5 categories. Use when the user runs /loop or asks for daily article refresh from X at midnight.
disable-model-invocation: true
metadata:
  schedule: "0 0 * * *"
  timezone: UTC
---

# /loop — Daily X Edition

Every 24 hours, publish a **new session** of Aether Daily: 25 articles (5 per category) sourced from X and ranked by impressions.

## When to Use

- User runs `/loop`
- User asks for daily X search by category
- GitHub Actions or local daemon should publish a new edition at midnight

## Quick Start

```bash
# Publish today's edition (uses X API when X_BEARER_TOKEN is set)
node scripts/refresh-articles.mjs --allow-fallback

# Force rebuild even if today's session exists
node scripts/refresh-articles.mjs --force --allow-fallback

# Validate shape + links
node scripts/verify-edition.mjs
node scripts/check-x-urls.mjs
```

Local midnight daemon:

```bash
bash .cursor/skills/loop/scripts/run-loop.sh start
```

## What Each 24h Session Does

1. Computes `sessionId` (YYYY-MM-DD in `LOOP_TIMEZONE`, default UTC)
2. Skips if that session is already published (use `--force` to override)
3. Archives the previous session to `data/sessions/{sessionId}.json`
4. Searches X for each category in `data/category-queries.json`
5. Ranks posts by `public_metrics.impression_count` (falls back to engagement score)
6. Selects top **5 posts per category** (25 total), deduped by tweet and author
7. Enriches headlines/subheadlines via `scripts/enrich-articles.mjs`
8. Sets the hero to the highest-impression story globally
9. Writes `data/articles.json` and appends to `loop/state.md`

## Category Queries

Configured in `data/category-queries.json`:

- MODELS
- TOOLS
- RESEARCH
- AGENTS
- COMMUNITY

## Agent Workflow

When `/loop` is invoked:

1. Ensure `X_BEARER_TOKEN` is set for live X data (otherwise `--allow-fallback` uses `data/seed-articles.json`)
2. Run `node scripts/refresh-articles.mjs --force --allow-fallback`
3. Run `node scripts/verify-edition.mjs` — must pass (25 articles, 5 per category, 1 hero)
4. Run `node scripts/check-x-urls.mjs` when articles use live post URLs
5. Confirm `sessionId` is today and `edition` incremented
6. Commit `data/articles.json`, `data/sessions/*`, and `loop/state.md`
7. Push so the PWA loads the new session on next visit

## Verification

```bash
node scripts/refresh-articles.mjs --force --allow-fallback
node scripts/verify-edition.mjs
node -e "const f=require('./data/articles.json'); console.log(f.sessionId, f.edition, f.source, f.articles.filter(a=>a.isHero)[0]?.headline)"
```

Expected: today's `sessionId`, 25 articles, `source` of `x-api` or `seed-fallback`, exactly one hero.

## Production Schedule

GitHub Actions runs at **00:00 UTC** via `.github/workflows/daily-article-refresh.yml`.

Set `X_BEARER_TOKEN` in GitHub repository secrets for live X search. Without it, the workflow falls back to seed data.

## User Experience

When a user opens Aether Daily after a new session:

- Masthead shows the session date and edition number
- A **NEW EDITION** badge appears on first visit each session
- Category pages sort stories by impressions
- Hero story is the highest-impression post of the day
