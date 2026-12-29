# Aether Daily

Aether Daily is a public, newspaper-style AI news digest sourced from X. Each edition collects 25 stories from the last 24 hours, five in each of MODELS, TOOLS, RESEARCH, AGENTS, and COMMUNITY, and ranks them by engagement.

**Live site:** [https://ayycc.github.io/aether-daily/](https://ayycc.github.io/aether-daily/)

The site is a static GitHub Pages app. `index.html` loads the current edition from [`data/articles.json`](data/articles.json).

## How it works

1. A GitHub Actions workflow runs every day at 00:00 UTC.
2. `scripts/refresh-articles.mjs` builds a new session:
   - If `X_BEARER_TOKEN` is set, it searches the X API v2 recent-search endpoint.
   - If the token is missing or the API cannot fill a complete edition, it falls back to public, keyless profile RSS feeds listed in [`data/category-accounts.json`](data/category-accounts.json).
   - Posts older than 24 hours, replies, and retweets are dropped. Remaining posts are ranked by views when those counts are available.
3. The workflow validates the edition, checks that each story links to a live X post, then commits `data/articles.json`, `data/sessions/`, and `loop/state.md`.
4. GitHub Pages republishes `main`, and the site picks up the new feed on the next visit.

The previous July 2026 seed edition stayed live because the scheduled workflow kept failing: repository secret `X_BEARER_TOKEN` was empty, and the old seed fallback could not satisfy the 24-hour freshness rule. GitHub later disabled the workflow for inactivity.

## Run locally

The web app must be served over HTTP:

```bash
python3 -m http.server 8000
```

Open [http://localhost:8000/](http://localhost:8000/).

Refresh today's edition:

```bash
# Uses the X API when X_BEARER_TOKEN is set; otherwise the keyless RSS fallback
node scripts/refresh-articles.mjs --force --allow-fallback

# Validate shape, 24-hour freshness, and X links
node scripts/verify-edition.mjs --require-fresh --today
node scripts/check-x-urls.mjs
```

Optional checks:

```bash
npm test
```

Node 22 is enough for the pipeline. The scripts use Node builtins and `fetch` only.

## Daily refresh and deployment

| Piece | What it does |
| --- | --- |
| [`.github/workflows/daily-article-refresh.yml`](.github/workflows/daily-article-refresh.yml) | Scheduled and manual refresh |
| [`scripts/refresh-articles.mjs`](scripts/refresh-articles.mjs) | Builds and writes the edition |
| [`scripts/fetch-x-edition.mjs`](scripts/fetch-x-edition.mjs) | X API fetch, with RSS fallback |
| [`scripts/fetch-rss-edition.mjs`](scripts/fetch-rss-edition.mjs) | Keyless fallback from public profile RSS |
| GitHub Pages | Serves `main` at the live URL above |

`X_BEARER_TOKEN` is optional. Add it under **Settings → Secrets and variables → Actions** if you want official X API search. The daily job can still publish without it.

If GitHub has disabled **Daily X edition** after a long idle period, re-enable it on the Actions tab, then run **Daily X edition** once with **Run workflow**. After that, the 00:00 UTC schedule continues on its own.

## Other docs

- [`instructions.md`](instructions.md) — iPhone Home Screen and native app setup
- [`AetherDaily/README.md`](AetherDaily/README.md) — SwiftUI app notes
