# Aether Daily

Aether Daily is a public, newspaper-style AI news digest. Each edition collects 25 stories from the last 24 hours, five in each of MODELS, TOOLS, RESEARCH, AGENTS, and COMMUNITY.

**Live site:** [https://ayycc.github.io/aether-daily/](https://ayycc.github.io/aether-daily/)

The site is a static GitHub Pages app. `index.html` loads the current edition from [`data/articles.json`](data/articles.json).

## How it works

1. A GitHub Actions workflow runs every day at 00:00 UTC.
2. `scripts/refresh-articles.mjs` builds a new session:
   - If `X_BEARER_TOKEN` is set, it searches the official X API v2 recent-search endpoint and ranks posts by impressions.
   - If the token is missing or the API cannot fill a complete edition, it uses official, public, keyless sources listed in [`data/public-sources.json`](data/public-sources.json): AI lab and company RSS/Atom feeds, the arXiv API, the Hacker News API, and GitHub release feeds.
   - Stories older than 24 hours are dropped. Hacker News stories are ranked by score; other fallback stories are ranked by recency.
3. The workflow validates the edition, checks that each story URL is a reachable public link, then commits `data/articles.json`, `data/sessions/`, and `loop/state.md`.
4. GitHub Pages republishes `main`, and the site picks up the new feed on the next visit.

## Run locally

The web app must be served over HTTP:

```bash
python3 -m http.server 8000
```

Open [http://localhost:8000/](http://localhost:8000/).

Refresh today's edition:

```bash
# Uses the X API when X_BEARER_TOKEN is set; otherwise the keyless public-source fallback
node scripts/refresh-articles.mjs --force --allow-fallback

# Validate shape, 24-hour freshness, and story links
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
| [`scripts/fetch-x-edition.mjs`](scripts/fetch-x-edition.mjs) | Official X API fetch, with public-source fallback |
| [`scripts/fetch-public-edition.mjs`](scripts/fetch-public-edition.mjs) | Keyless fallback from official public feeds and APIs |
| GitHub Pages | Serves `main` at the live URL above |

`X_BEARER_TOKEN` is optional. Add it under **Settings → Secrets and variables → Actions** if you want official X API search. The daily job can still publish without it.

If GitHub has disabled **Daily X edition** after a long idle period, re-enable it on the Actions tab, then run **Daily X edition** once with **Run workflow**. After that, the 00:00 UTC schedule continues on its own.

## Other docs

- [`instructions.md`](instructions.md) — iPhone Home Screen and native app setup
- [`AetherDaily/README.md`](AetherDaily/README.md) — SwiftUI app notes
