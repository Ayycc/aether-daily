const ITEM_RE = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
const ENTRY_RE = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;

export function decodeXmlEntities(value) {
  return String(value ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
}

function tagValue(block, tag) {
  const match = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return match ? decodeXmlEntities(match[1]).trim() : '';
}

function atomLink(block) {
  const hrefMatch = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (hrefMatch) {
    return decodeXmlEntities(hrefMatch[1]).trim();
  }
  return tagValue(block, 'link') || tagValue(block, 'id');
}

export function parseRssItems(xml) {
  const items = [];
  const source = String(xml ?? '');

  for (const match of source.matchAll(ITEM_RE)) {
    const block = match[1];
    const title = tagValue(block, 'title');
    const description = tagValue(block, 'description') || tagValue(block, 'content:encoded');
    const pubDate = tagValue(block, 'pubDate') || tagValue(block, 'dc:date');
    const guid = tagValue(block, 'guid');
    const link = tagValue(block, 'link');
    const creator = tagValue(block, 'dc:creator');
    const tweetId = extractTweetId(guid) ?? extractTweetId(link);

    items.push({
      title,
      description,
      pubDate,
      guid,
      link,
      creator,
      tweetId,
    });
  }

  if (items.length) {
    return items;
  }

  for (const match of source.matchAll(ENTRY_RE)) {
    const block = match[1];
    const title = tagValue(block, 'title');
    const description = tagValue(block, 'summary') || tagValue(block, 'content');
    const pubDate = tagValue(block, 'published') || tagValue(block, 'updated');
    const guid = tagValue(block, 'id');
    const link = atomLink(block);

    items.push({
      title,
      description,
      pubDate,
      guid,
      link,
      creator: tagValue(block, 'name'),
      tweetId: null,
    });
  }

  return items;
}

export function extractTweetId(value) {
  const text = String(value ?? '');
  const fromPath = text.match(/\/status\/(\d+)/);
  if (fromPath) {
    return fromPath[1];
  }
  if (/^\d{5,}$/.test(text.trim())) {
    return text.trim();
  }
  return null;
}

export function isReplyTitle(title) {
  return /^R to @/i.test(String(title ?? '').trim());
}

export function isRetweetTitle(title) {
  return /^(RT by @|RT @)/i.test(String(title ?? '').trim());
}

export function stripPinnedPrefix(title) {
  return String(title ?? '').replace(/^Pinned:\s*/i, '').trim();
}

export function htmlToPlainText(html) {
  return decodeXmlEntities(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function textMatchesKeywords(text, keywords) {
  if (!keywords?.length) {
    return true;
  }

  const haystack = String(text ?? '').toLowerCase();
  return keywords.some((keyword) => {
    const needle = String(keyword).toLowerCase().trim();
    if (!needle) {
      return false;
    }
    if (needle.length <= 3 || needle.includes(' ')) {
      const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(haystack);
    }
    return haystack.includes(needle);
  });
}
