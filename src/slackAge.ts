// Age filter for the Slack inbox list.
//
// The list shows only messages from the last 24 hours. This file has no
// SDK, DOM, or network code. main.ts calls filterRecent when the inbox
// loads. The check script scripts/slackAge.check.ts tests it with plain Node.
//
// The server sets `ts` to the Slack timestamp: seconds since 1970, with a
// fraction, as a string such as "1766300000.000200". A message with no
// usable `ts` stays in the list. The server sample messages have no `ts`,
// and the app does not hide a message it cannot date.

export const DAY_MS = 86_400_000

// The only field the filter reads.
export interface DatedMessage {
  ts?: string | number | null
}

// Reads `ts` as milliseconds since 1970. Returns null when `ts` is
// missing, empty, or not a number.
function tsToMs(ts: unknown): number | null {
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts * 1000 : null
  if (typeof ts !== 'string' || ts.trim() === '') return null
  const seconds = Number(ts)
  return Number.isFinite(seconds) ? seconds * 1000 : null
}

// True when the message is at most 24 hours old, or when it has no date.
// A message dated in the future also stays. The phone clock can run a few
// minutes behind the Slack clock, so a message can look newer than now.
export function isWithinLastDay(msg: DatedMessage, nowMs: number = Date.now()): boolean {
  const ms = tsToMs(msg.ts)
  if (ms === null) return true
  return nowMs - ms <= DAY_MS
}

// Keeps the messages from the last 24 hours. The order does not change.
export function filterRecent<T extends DatedMessage>(messages: T[], nowMs: number = Date.now()): T[] {
  return messages.filter((m) => isWithinLastDay(m, nowMs))
}
