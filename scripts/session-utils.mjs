#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = join(__dirname, '..', 'data', 'category-queries.json');

const DEFAULT_TIMEZONE = 'UTC';

export function getLoopTimezone() {
  return process.env.LOOP_TIMEZONE || DEFAULT_TIMEZONE;
}

export function loadWindowConfig() {
  const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  return {
    maxAgeHours: config.maxAgeHours ?? 24,
    windowMode: config.windowMode ?? 'session',
  };
}

export function sessionIdForDate(date = new Date(), timeZone = getLoopTimezone()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function sessionIdForNow(date = new Date()) {
  return sessionIdForDate(date);
}

function getZonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((part) => [part.type, part.value])
  );

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

export function getSessionMeta(date = new Date(), timeZone = getLoopTimezone()) {
  const sessionId = sessionIdForDate(date, timeZone);
  const { year, month, day } = getZonedParts(date, timeZone);

  const sessionStartedAt = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  const sessionExpiresAt = new Date(Date.UTC(year, month - 1, day + 1, 0, 0, 0));

  return {
    sessionId,
    sessionStartedAt: sessionStartedAt.toISOString(),
    sessionExpiresAt: sessionExpiresAt.toISOString(),
    timezone: timeZone,
  };
}

export function getEditionWindow(date = new Date(), timeZone = getLoopTimezone()) {
  const { maxAgeHours, windowMode } = loadWindowConfig();
  const sessionMeta = getSessionMeta(date, timeZone);

  if (windowMode === 'rolling') {
    const end = date;
    const start = new Date(date.getTime() - maxAgeHours * 60 * 60 * 1000);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      maxAgeHours,
      windowMode,
      sessionMeta,
    };
  }

  const start = new Date(sessionMeta.sessionStartedAt);
  const sessionEnd = new Date(sessionMeta.sessionExpiresAt);
  const effectiveEnd = date.getTime() < sessionEnd.getTime() ? date : sessionEnd;

  return {
    startIso: start.toISOString(),
    endIso: effectiveEnd.toISOString(),
    maxAgeHours,
    windowMode,
    sessionMeta,
  };
}

export function isWithinEditionWindow(publishedAt, window) {
  if (!publishedAt || !window) {
    return false;
  }

  const timestamp = new Date(publishedAt).getTime();
  const start = new Date(window.startIso).getTime();
  const end = new Date(window.endIso).getTime();

  if (Number.isNaN(timestamp) || Number.isNaN(start) || Number.isNaN(end)) {
    return false;
  }

  return timestamp >= start && timestamp <= end;
}

export function hoursAgoIso(hours, date = new Date()) {
  return new Date(date.getTime() - hours * 60 * 60 * 1000).toISOString();
}
