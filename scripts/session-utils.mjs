#!/usr/bin/env node

const DEFAULT_TIMEZONE = 'UTC';

export function getLoopTimezone() {
  return process.env.LOOP_TIMEZONE || DEFAULT_TIMEZONE;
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

export function hoursAgoIso(hours, date = new Date()) {
  return new Date(date.getTime() - hours * 60 * 60 * 1000).toISOString();
}
