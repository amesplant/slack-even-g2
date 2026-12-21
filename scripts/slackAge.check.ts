// Checks for the age filter in src/slackAge.ts. No test library needed.
// Run: npm test   (Node 22.18 or newer runs .ts files directly)

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAY_MS, filterRecent, isWithinLastDay } from '../src/slackAge.ts'

const NOW = 1_766_300_000_000 // a fixed "now" in milliseconds
const HOUR = 3_600_000

// A Slack ts for a message that is `ageMs` old at NOW.
function tsAgo(ageMs: number): string {
  return ((NOW - ageMs) / 1000).toFixed(6)
}

test('keeps a message from 23 hours ago', () => {
  assert.equal(isWithinLastDay({ ts: tsAgo(23 * HOUR) }, NOW), true)
})

test('hides a message from 25 hours ago', () => {
  assert.equal(isWithinLastDay({ ts: tsAgo(25 * HOUR) }, NOW), false)
})

test('keeps a message that is exactly 24 hours old', () => {
  assert.equal(isWithinLastDay({ ts: tsAgo(DAY_MS) }, NOW), true)
})

test('hides a message one second past 24 hours', () => {
  assert.equal(isWithinLastDay({ ts: tsAgo(DAY_MS + 1000) }, NOW), false)
})

test('keeps a message with no ts', () => {
  assert.equal(isWithinLastDay({}, NOW), true)
  assert.equal(isWithinLastDay({ ts: undefined }, NOW), true)
  assert.equal(isWithinLastDay({ ts: null }, NOW), true)
})

test('keeps a message with an empty ts', () => {
  assert.equal(isWithinLastDay({ ts: '' }, NOW), true)
  assert.equal(isWithinLastDay({ ts: '   ' }, NOW), true)
})

test('keeps a message with a ts that is not a number', () => {
  assert.equal(isWithinLastDay({ ts: 'abc' }, NOW), true)
})

test('keeps a message dated a few minutes in the future', () => {
  assert.equal(isWithinLastDay({ ts: tsAgo(-3 * 60 * 1000) }, NOW), true)
})

test('accepts ts as a string and as a number', () => {
  const recent = (NOW - HOUR) / 1000
  const old = (NOW - 30 * HOUR) / 1000
  assert.equal(isWithinLastDay({ ts: String(recent) }, NOW), true)
  assert.equal(isWithinLastDay({ ts: recent }, NOW), true)
  assert.equal(isWithinLastDay({ ts: String(old) }, NOW), false)
  assert.equal(isWithinLastDay({ ts: old }, NOW), false)
})

test('filterRecent keeps the order', () => {
  const list = [
    { id: 'a', ts: tsAgo(2 * HOUR) },
    { id: 'b', ts: tsAgo(40 * HOUR) },
    { id: 'c' },
    { id: 'd', ts: tsAgo(10 * HOUR) },
    { id: 'e', ts: tsAgo(30 * HOUR) },
  ]
  assert.deepEqual(filterRecent(list, NOW).map((m) => m.id), ['a', 'c', 'd'])
})

test('filterRecent returns an empty list when every message is old', () => {
  const list = [{ id: 'a', ts: tsAgo(48 * HOUR) }, { id: 'b', ts: tsAgo(72 * HOUR) }]
  assert.deepEqual(filterRecent(list, NOW), [])
})
