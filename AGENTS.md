# AGENTS.md

## Cursor Cloud specific instructions

**Product:** Aether Daily — a newspaper-style AI news digest. Three parts share this repo:
- **Web app / PWA (primary product):** single-file `index.html` (Tailwind CDN + vanilla JS) that fetches `data/articles.json` at runtime.
- **Content pipeline (optional):** Node ESM scripts in `scripts/*.mjs` that build `data/articles.json`.
- **Native iOS app (out of scope on Linux):** `AetherDaily/*.swift` — requires macOS + Xcode, cannot build/run here.

**No dependencies to install.** There is no `package.json`/lockfile; the pipeline scripts use only Node builtins + global `fetch`. Node 22 and Python 3 are the only runtimes needed and are already present. There is no lint step and no automated test framework — the `scripts/verify-*.mjs` / `scripts/check-*.mjs` scripts are the closest thing to tests.

### Running the web app (the thing to test end-to-end)
Serve the repo root over HTTP and open `http://localhost:8000/`:
```bash
python3 -m http.server 8000
```
The app must be served over HTTP, not opened via `file://`, because it does `fetch('data/articles.json')`.

**Expected gotcha — "EDITION EXPIRED" banner:** the committed `data/articles.json` is dated a fixed day in the past, so once real time passes its `sessionExpiresAt`, the app shows an `EDITION EXPIRED` banner at the top. This is non-blocking: the masthead, hero story, category pages, and story detail modal all still render normally. Don't treat it as a failure.

### Content pipeline (optional)
Regenerating the feed offline usually fails by design:
```bash
node scripts/refresh-articles.mjs --force --allow-fallback   # commonly errors here
```
It throws `No seed articles fall within the edition window` whenever `data/seed-articles.json` dates fall outside the rolling 24h window (the common case in this environment). Live regeneration needs `X_BEARER_TOKEN` set (X API v2 recent-search); `--no-require-fresh` does **not** override the fallback window check.

Validation scripts work against the already-committed data and are safe to run:
```bash
node scripts/verify-edition.mjs      # validates shape/window of data/articles.json
node scripts/check-x-urls.mjs        # makes live network calls to verify each article's X URL
```

See `.cursor/skills/loop/SKILL.md` and `instructions.md` for full pipeline/app details; `.github/workflows/daily-article-refresh.yml` is the production daily cron.
