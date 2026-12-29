# Aether Daily — iPhone Setup Instructions

Aether Daily is a newspaper-style AI digest. When an X API token is configured, editions can be sourced from X; otherwise they are built from official public feeds and APIs. The live edition is published on **GitHub Pages** and refreshes every 24 hours. You can use it on iPhone in two ways:

| Method | Requires | Best for |
|--------|----------|----------|
| **Add to Home Screen** (PWA) | iPhone only | Fastest setup, always matches the live site |
| **Native SwiftUI app** | Mac + Xcode | Custom native UI, App Store distribution |

---

## Live URLs

| Resource | URL |
|----------|-----|
| **App (GitHub Pages)** | https://ayycc.github.io/aether-daily/ |
| **Edition feed (JSON)** | https://ayycc.github.io/aether-daily/data/articles.json |
| **Repository** | https://github.com/Ayycc/aether-daily |

The feed contains 25 articles (5 per category: MODELS, TOOLS, RESEARCH, AGENTS, COMMUNITY), session metadata, and impression-ranked hero story. GitHub Actions publishes a new edition daily at **00:00 UTC**.

---

## Option 1 — Add to Home Screen (recommended)

This installs the GitHub Pages site as a full-screen app on your iPhone. No Mac or Xcode required.

### Steps

1. On your iPhone, open **Safari** and go to:
   ```
   https://ayycc.github.io/aether-daily/
   ```

2. Wait for the edition to load (masthead, hero story, category rows).

3. Tap the **Share** button (square with arrow).

4. Scroll down and tap **Add to Home Screen**.

5. Name it **Aether Daily** (or keep the default) and tap **Add**.

6. Open **Aether Daily** from your Home Screen. It runs full-screen like a native app.

### Tips

- **Pull down or hard-refresh** if you want the latest edition after midnight UTC. The site cache-busts the feed automatically.
- A **NEW EDITION** badge appears the first time you open a new daily session.
- Tap any story to read it, then **VIEW SOURCE** or **VIEW POST ON X** to open the original link.
- Category pages sort stories by impressions (views).

---

## Option 2 — Native SwiftUI app (Xcode)

The `AetherDaily/` folder contains a SwiftUI iPhone app. Out of the box it uses bundled sample data; follow the steps below to load the **live GitHub Pages feed** instead.

### Requirements

- Mac with **Xcode 15+**
- **Apple ID** (free account works for personal device testing)
- iPhone running **iOS 17+** (simulator or physical device)
- Internet connection (app fetches from GitHub Pages)

### 1. Clone the repository

```bash
git clone https://github.com/Ayycc/aether-daily.git
cd aether-daily
```

### 2. Create an Xcode project

1. Open **Xcode** → **File → New → Project**
2. Choose **iOS → App**
3. Settings:
   - **Product Name:** `AetherDaily`
   - **Interface:** SwiftUI
   - **Language:** Swift
   - **Minimum Deployments:** iOS 17.0
4. Save the project anywhere (e.g. `~/Developer/AetherDaily`)

### 3. Add the source files

1. In Xcode, delete the default `ContentView.swift` and `AetherDailyApp.swift`.
2. Drag these files from the cloned repo into your Xcode project (check **Copy items if needed**):
   - `AetherDaily/AetherDailyApp.swift`
   - `AetherDaily/ContentView.swift`

### 4. Wire the app to GitHub Pages

Replace the hardcoded `sampleArticles` loader with a network fetch from the live feed.

**Feed URL to use:**

```
https://ayycc.github.io/aether-daily/data/articles.json
```

**Minimal fetch pattern** (add to `ContentView.swift` or a new `FeedService.swift`):

```swift
struct FeedResponse: Decodable {
    let edition: Int
    let sessionId: String
    let sessionExpiresAt: String
    let articles: [FeedArticle]
}

struct FeedArticle: Decodable, Identifiable {
    let id: Int
    let headline: String
    let subheadline: String
    let summary: String
    let author: String
    let handle: String
    let timestamp: String
    let likes: Int
    let impressions: Int?
    let xURL: String
    let xLinkType: String?
    let category: String
    let isHero: Bool
}

@MainActor
func loadFeed() async throws -> [FeedArticle] {
    let url = URL(string: "https://ayycc.github.io/aether-daily/data/articles.json")!
    var request = URLRequest(url: url)
    request.cachePolicy = .reloadIgnoringLocalCacheData
    let (data, _) = try await URLSession.shared.data(for: request)
    let feed = try JSONDecoder().decode(FeedResponse.self, from: data)
    return feed.articles
}
```

Call `loadFeed()` from `.task` or `.refreshable` on your root view. Map `FeedArticle` into your existing `Article` model, or update `Article` to match the JSON fields.

> **Note:** Categories in the live feed are uppercase (`MODELS`, `TOOLS`, …). Update any category filters in `ContentView.swift` accordingly.

### 5. Run on simulator or device

**Simulator**

1. Select an iPhone simulator (e.g. iPhone 16 Pro).
2. Press **⌘R** to build and run.

**Physical iPhone**

1. Connect your iPhone via USB or Wi-Fi debugging.
2. In Xcode: **Signing & Capabilities** → select your **Team** (Apple ID).
3. On iPhone: **Settings → General → VPN & Device Management** → trust your developer certificate.
4. Select your device and press **⌘R**.

No extra App Transport Security config is needed — GitHub Pages serves over HTTPS.

### 6. Verify live data

When the app loads, confirm:

- Edition number and session date match https://ayycc.github.io/aether-daily/
- Hero story is the highest-impression article
- **View on X** opens the correct post URL
- Pull-to-refresh fetches a new copy of `articles.json`

---

## Keeping the edition fresh

| What | How |
|------|-----|
| **Automatic updates** | GitHub Actions runs daily at 00:00 UTC and commits a new `data/articles.json` |
| **Manual refresh** | Repo maintainers can run `node scripts/refresh-articles.mjs --force --allow-fallback`. `X_BEARER_TOKEN` is optional; without it the pipeline uses official public feeds and APIs. |
| **24-hour window** | Only posts from the last 24 hours are included (see `data/category-queries.json`) |

PWA users get updates on next visit. Native app users should refetch the feed URL on launch or pull-to-refresh.

---

## Troubleshooting

### PWA shows an old edition

- Force-quit Safari/the Home Screen app and reopen.
- In Safari, open the site directly and reload before launching from Home Screen.

### Native app shows sample data only

- Confirm you replaced `sampleArticles` with the GitHub Pages fetch.
- Check Xcode console for network errors.
- Verify the feed loads in Safari: https://ayycc.github.io/aether-daily/data/articles.json

### “Untrusted Developer” on iPhone

- **Settings → General → VPN & Device Management** → tap your developer profile → **Trust**.

### Xcode signing errors

- Set a unique **Bundle Identifier** (e.g. `com.yourname.AetherDaily`).
- Select your Apple ID under **Signing & Capabilities → Team**.

### GitHub Pages not loading

- Confirm Pages is enabled: repo **Settings → Pages → Source: Deploy from branch `main` / root**.
- Allow a few minutes after the first deploy; status is visible under **Settings → Pages**.

---

## Related docs

- `AetherDaily/README.md` — native app feature overview
- `.cursor/skills/loop/SKILL.md` — how daily X editions are built and published
