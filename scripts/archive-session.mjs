#!/usr/bin/env node

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SESSIONS_DIR = join(__dirname, '..', 'data', 'sessions');

export function archiveSession(feed) {
  if (!feed?.sessionId || !feed?.articles?.length) {
    return null;
  }

  mkdirSync(SESSIONS_DIR, { recursive: true });
  const archivePath = join(SESSIONS_DIR, `${feed.sessionId}.json`);
  writeFileSync(archivePath, `${JSON.stringify(feed, null, 2)}\n`, 'utf8');
  return archivePath;
}

export function sessionArchiveExists(sessionId) {
  return existsSync(join(SESSIONS_DIR, `${sessionId}.json`));
}
