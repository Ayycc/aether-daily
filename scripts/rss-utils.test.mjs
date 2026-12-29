import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRssItems,
  extractTweetId,
  isReplyTitle,
  isRetweetTitle,
  stripPinnedPrefix,
  htmlToPlainText,
  textMatchesKeywords,
} from './rss-utils.mjs';

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Pinned: New model card is live</title>
      <dc:creator>@OpenAI</dc:creator>
      <description><![CDATA[<p>New model card is live.<br>Read more.</p>]]></description>
      <pubDate>Tue, 29 Dec 2026 15:55:47 GMT</pubDate>
      <guid isPermaLink="false">2137940655716356180</guid>
      <link>https://openai.com/index/voyager</link>
    </item>
    <item>
      <title>R to @OpenAI: following up</title>
      <guid isPermaLink="false">2137940655716356181</guid>
      <link>https://openai.com/index/animating-worlds</link>
    </item>
  </channel>
</rss>`;

test('parseRssItems extracts tweet ids, dates, and CDATA text', () => {
  const items = parseRssItems(SAMPLE_RSS);
  assert.equal(items.length, 2);
  assert.equal(items[0].tweetId, '2137940655716356180');
  assert.equal(items[0].pubDate, 'Tue, 29 Dec 2026 15:55:47 GMT');
  assert.match(htmlToPlainText(items[0].description), /New model card is live/);
});

test('reply and retweet titles are detected', () => {
  assert.equal(isReplyTitle('R to @OpenAI: following up'), true);
  assert.equal(isRetweetTitle('RT by @sama: hello'), true);
  assert.equal(isReplyTitle('New model card is live'), false);
});

test('stripPinnedPrefix and keyword matching', () => {
  assert.equal(stripPinnedPrefix('Pinned: New model card is live'), 'New model card is live');
  assert.equal(extractTweetId('https://x.com/OpenAI/status/12345678901'), '12345678901');
  assert.equal(textMatchesKeywords('Shipping a new agent workflow', ['agent', 'paper']), true);
  assert.equal(textMatchesKeywords('Apple cider is winter lemonade', ['agent', 'llm']), false);
  assert.equal(textMatchesKeywords('Being back in Thailand after 4 years', ['ai']), false);
  assert.equal(textMatchesKeywords('I asked an AI to review this', ['ai']), true);
});

test('parseRssItems reads Atom entries', () => {
  const atom = `<?xml version="1.0"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <title>Release v1.2.3</title>
      <link href="https://github.com/pytorch/pytorch/releases/tag/v1.2.3"/>
      <id>tag:github.com,2008:Repository/1/v1.2.3</id>
      <updated>2026-12-29T12:00:00Z</updated>
      <summary>Bug fixes</summary>
    </entry>
  </feed>`;
  const items = parseRssItems(atom);
  assert.equal(items.length, 1);
  assert.equal(items[0].link, 'https://github.com/pytorch/pytorch/releases/tag/v1.2.3');
  assert.equal(items[0].pubDate, '2026-12-29T12:00:00Z');
});
