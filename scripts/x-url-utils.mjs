#!/usr/bin/env node

const PLACEHOLDER_STATUS = /\/status\/\d*0{7,}\d*$/;
const ALLOWED_X_HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'mobile.x.com']);

/** Verified post URLs checked against live X pages. */
export const VERIFIED_POST_URLS = {
  0: 'https://x.com/OpenAI/status/2070555272230384038',
  1: 'https://x.com/claudeai/status/2069468693017268244',
  2: 'https://x.com/Alibaba_Qwen/status/2069720365442719867',
  3: 'https://x.com/NousResearch/status/2070610321278988385',
  4: 'https://x.com/heyalexmoore/status/2070857558886351096',
  7: 'https://x.com/xai/status/1868045124028268983',
  9: 'https://x.com/cursor_ai/status/2039768512894505086',
};

/** Fallback links when a handle or placeholder post is invalid. */
export const SPECIAL_LINKS = {
  21: {
    xURL: 'https://x.com/search?q=AI%20Twitter%20Spaces&src=typed_query',
    xLinkType: 'search',
  },
};

const PROFILE_HANDLE_OVERRIDES = {
  '@AutoGPT': 'SignificantGravitas',
};

export function isPlaceholderXUrl(url) {
  return !url || PLACEHOLDER_STATUS.test(url);
}

/** Returns a safe https://x.com|twitter.com URL, or null if the URL is not allowlisted. */
export function sanitizeXUrl(url) {
  if (!url || typeof url !== 'string') {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_X_HOSTS.has(host)) {
    return null;
  }

  // Block credentials / unexpected ports
  if (parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
    return null;
  }

  return parsed.toString();
}

export function isAllowedXUrl(url) {
  return sanitizeXUrl(url) !== null;
}

function isPrivateHostname(hostname) {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '127.0.0.1' ||
    host === '::1' ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
  );
}

/** Returns a safe public https URL, or null if the URL is not usable as a story link. */
export function sanitizeStoryUrl(url) {
  if (!url || typeof url !== 'string') {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }

  if (parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || isPrivateHostname(host) || host.includes(' ')) {
    return null;
  }

  return parsed.toString();
}

export function isAllowedStoryUrl(url) {
  return sanitizeStoryUrl(url) !== null;
}

export function sanitizeXUsername(handleOrUsername) {
  const raw = String(handleOrUsername ?? '')
    .replace(/^@/, '')
    .trim();
  // X usernames: letters, numbers, underscore; max 15 chars typically, allow up to 15+ for safety of overrides
  if (!/^[A-Za-z0-9_]{1,30}$/.test(raw)) {
    return null;
  }
  return raw;
}

export function profileUrlFromHandle(handle) {
  const override = PROFILE_HANDLE_OVERRIDES[handle];
  const username = sanitizeXUsername(override ?? handle);
  if (!username) {
    return 'https://x.com/';
  }
  return `https://x.com/${username}`;
}

export function resolveArticleXLink(article) {
  const storyUrl = sanitizeStoryUrl(article.xURL);
  if (storyUrl && !sanitizeXUrl(storyUrl)) {
    return { xURL: storyUrl, xLinkType: article.xLinkType ?? 'source' };
  }

  if (article.tweetId && article.xURL && !isPlaceholderXUrl(article.xURL)) {
    const safe = sanitizeXUrl(article.xURL);
    if (safe) {
      return { xURL: safe, xLinkType: 'post' };
    }
  }

  const special = SPECIAL_LINKS[article.id];
  if (special) {
    const safe = sanitizeXUrl(special.xURL);
    if (safe) {
      return { xURL: safe, xLinkType: special.xLinkType };
    }
  }

  if (article.xURL && !isPlaceholderXUrl(article.xURL)) {
    const safe = sanitizeXUrl(article.xURL) ?? sanitizeStoryUrl(article.xURL);
    if (safe) {
      return { xURL: safe, xLinkType: article.xLinkType ?? (sanitizeXUrl(safe) ? 'post' : 'source') };
    }
  }

  const verified = VERIFIED_POST_URLS[article.id];
  if (verified) {
    return { xURL: verified, xLinkType: 'post' };
  }

  return {
    xURL: profileUrlFromHandle(article.handle),
    xLinkType: 'profile',
  };
}

export async function checkStoryUrl(url) {
  const safeUrl = sanitizeStoryUrl(url);
  if (!safeUrl) {
    return { ok: false, error: 'URL must be a public https link.' };
  }

  try {
    const response = await fetch(safeUrl, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AetherDaily/1.0)' },
    });

    const finalUrl = sanitizeStoryUrl(response.url);
    if (!finalUrl) {
      return { ok: false, status: response.status, error: 'Redirect left public https URLs.' };
    }

    const reachable = response.ok || [401, 403, 405, 429].includes(response.status);
    if (!reachable) {
      return { ok: false, status: response.status, error: `Unexpected status ${response.status}.` };
    }

    if (sanitizeXUrl(finalUrl)) {
      const html = await response.text();
      const broken =
        /Nothing to see here|This Post was deleted|This account doesn't exist|Account suspended|page doesn't exist/i.test(
          html
        );
      return { ok: !broken, status: response.status, broken };
    }

    return { ok: true, status: response.status, broken: false };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function checkXUrl(url) {
  const safeUrl = sanitizeXUrl(url);
  if (!safeUrl) {
    return { ok: false, error: 'URL host/scheme is not allowlisted (https://x.com or https://twitter.com only).' };
  }

  try {
    const response = await fetch(safeUrl, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AetherDaily/1.0)' },
    });

    // After redirects, ensure we did not leave the allowlisted hosts
    const finalUrl = sanitizeXUrl(response.url);
    if (!finalUrl) {
      return { ok: false, status: response.status, error: 'Redirect left allowlisted X hosts.' };
    }

    const html = await response.text();
    const broken =
      /Nothing to see here|This Post was deleted|This account doesn't exist|Account suspended|page doesn't exist/i.test(
        html
      );
    return { ok: response.ok && !broken, status: response.status, broken };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
