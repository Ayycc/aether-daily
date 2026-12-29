export const TWITTER_EPOCH_MS = 1288834974657;

export function tweetIdFromUrl(xURL) {
  const match = xURL?.match(/\/status\/(\d+)/);
  return match?.[1] ?? null;
}

export function publishedAtFromTweetId(tweetId) {
  if (!tweetId || !/^\d+$/.test(String(tweetId))) {
    return null;
  }

  try {
    const timestampMs = Number((BigInt(tweetId) >> 22n) + BigInt(TWITTER_EPOCH_MS));
    if (Number.isNaN(timestampMs)) {
      return null;
    }
    return new Date(timestampMs).toISOString();
  } catch {
    return null;
  }
}

export function resolvePublishedAt(article) {
  const tweetId = article.tweetId ?? (article.xLinkType === 'source' ? null : tweetIdFromUrl(article.xURL));
  const fromTweetId = publishedAtFromTweetId(tweetId);
  if (fromTweetId) {
    return fromTweetId;
  }

  if (article.publishedAt) {
    const parsed = new Date(article.publishedAt).getTime();
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  return null;
}
