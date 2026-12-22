// Checks for the reply helpers in src/requests.ts. No test library needed.
// Run: npm test   (Node 22.18 or newer runs .ts files directly)

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { byteLength } from '../src/day.ts'
import {
  CONFIRM_DIRECTIONS,
  CONFIRM_MAX_CHARS,
  CONFIRM_SHOW_CHARS,
  DETAIL_DIRECTIONS,
  removeRequest,
  replyErrorMessage,
  replyNeedsRefresh,
  REQUEST_MENU_NAMES,
  requestDetailLines,
  requestsTitle,
  teamworkConfirmText,
  type TeamworkRequest,
} from '../src/requests.ts'
import { MOCK_REQUESTS, MOCK_VOICE_TRANSCRIPT } from '../src/requestsMock.ts'

function item(over: Partial<TeamworkRequest> = {}): TeamworkRequest {
  return {
    id: 'c-1', taskId: 't-1', project: 'Credit Karma', task: 'Table scroll on phones', from: 'Haley',
    at: '2026-12-16T18:20:00Z', ageDays: 5, text: 'Can you answer?', url: 'https://example.com', ...over,
  }
}

const TWO_SENTENCES = "Let's stack the columns on phones. I will update the task today."

test('the confirm page has the sender, the task, the transcript, the rule, and the directions', () => {
  assert.equal(
    teamworkConfirmText(item(), TWO_SENTENCES),
    'Reply to Haley on "Table scroll on phones":\n\n' +
      "Let's stack the columns on phones. I will update the task today.\n" +
      '--------------------------------\n' +
      'Press: post\n' +
      'Double-press: cancel',
  )
  assert.deepEqual(CONFIRM_DIRECTIONS, ['Press: post', 'Double-press: cancel'])
  assert.equal(teamworkConfirmText(item(), MOCK_VOICE_TRANSCRIPT), teamworkConfirmText(item(), TWO_SENTENCES))
})

test('the confirm page uses only the first name of the sender', () => {
  assert.ok(teamworkConfirmText(item({ from: 'Haley Ross' }), 'ok').startsWith('Reply to Haley on '))
  assert.ok(teamworkConfirmText(item({ from: '  Marta   Lind ' }), 'ok').startsWith('Reply to Marta on '))
  assert.ok(teamworkConfirmText(item({ from: '' }), 'ok').startsWith('Reply to the sender on '))
  const long = teamworkConfirmText(item({ from: 'N'.repeat(80) }), 'ok')
  assert.ok(long.split('\n')[0].length <= 'Reply to '.length + 20 + ' on "'.length + 30 + 2)
})

test('the confirm page cuts a task title at 30 characters', () => {
  const exact = 'x'.repeat(30)
  assert.ok(teamworkConfirmText(item({ task: exact }), 'ok').includes(`on "${exact}":`))
  const cut = teamworkConfirmText(item({ task: 'A very long task title that cannot fit on the page at all' }), 'ok')
  assert.equal(cut.split('\n')[0], 'Reply to Haley on "A very long task title that c…":')
  const title = /on "(.*)":/.exec(cut.split('\n')[0])?.[1] ?? ''
  assert.equal(Array.from(title).length, 30)
  // Line breaks in a title become spaces.
  assert.ok(teamworkConfirmText(item({ task: 'Two\nlines' }), 'ok').includes('on "Two lines":'))
})

test('a transcript of 600 characters or fewer is shown whole', () => {
  const text = 'a'.repeat(CONFIRM_SHOW_CHARS)
  const page = teamworkConfirmText(item(), text)
  assert.ok(page.includes(`\n\n${text}\n${'-'.repeat(32)}\n`))
  assert.ok(!page.includes('more character'))
})

test('a transcript over 600 characters is cut and says how many characters are left out', () => {
  const text = 'b'.repeat(2000)
  const page = teamworkConfirmText(item(), text)
  assert.ok(page.includes(`\n\n${'b'.repeat(600)}… (1400 more characters)\n${'-'.repeat(32)}\n`))
  assert.ok(page.endsWith('Press: post\nDouble-press: cancel'))
  assert.ok(page.length <= CONFIRM_MAX_CHARS, String(page.length))
  assert.ok(teamworkConfirmText(item(), 'c'.repeat(601)).includes('… (1 more character)'))
})

test('the confirm page never passes 900 characters', () => {
  const transcripts = [
    '',
    'ok',
    'word '.repeat(500),
    'x'.repeat(2000),
    '😀'.repeat(2000),
    'あ'.repeat(2000),
    'line\n\n\nbreak '.repeat(200),
  ]
  const tasks = ['Hero', 'T'.repeat(200), '😀'.repeat(60)]
  const names = ['Haley', 'F'.repeat(80), '😀'.repeat(40)]
  for (const transcript of transcripts) {
    for (const task of tasks) {
      for (const from of names) {
        const page = teamworkConfirmText(item({ task, from }), transcript)
        assert.ok(page.length <= CONFIRM_MAX_CHARS, `${page.length}: ${transcript.slice(0, 12)}`)
        assert.ok(page.endsWith(`${'-'.repeat(32)}\n${CONFIRM_DIRECTIONS.join('\n')}`))
      }
    }
  }
  // A smaller limit also holds.
  assert.ok(teamworkConfirmText(item(), 'word '.repeat(500), 300).length <= 300)
})

test('the confirm page shows a transcript on one flat paragraph', () => {
  assert.ok(teamworkConfirmText(item(), 'one\n\ntwo   three').includes('\n\none two three\n'))
})

test('the error messages are plain for each server status', () => {
  assert.equal(replyErrorMessage(400), 'Reply not accepted: empty or over 2000 characters')
  assert.equal(replyErrorMessage(401), 'Reply key is wrong. Enter it again on the phone')
  assert.equal(replyErrorMessage(403), 'Not a current request any more')
  assert.equal(replyErrorMessage(409), 'Already sent')
  assert.equal(replyErrorMessage(429), 'Too many replies this hour, wait')
  assert.equal(replyErrorMessage(502), 'Teamwork failed')
  assert.equal(replyErrorMessage(503), 'Voice not set up')
  assert.equal(replyErrorMessage(404), 'Voice not set up')
  assert.equal(replyErrorMessage(0), 'Server unreachable or too slow. Check Teamwork before you try again')
  assert.equal(replyErrorMessage(500), 'Reply failed: server answered 500')
})

test('every error message fits the detail page', () => {
  for (const status of [0, 400, 401, 403, 404, 409, 429, 500, 502, 503]) {
    assert.ok(replyErrorMessage(status).length <= 80, String(status))
  }
})

test('only a 403 and a 409 ask for a new list', () => {
  assert.deepEqual([400, 401, 403, 404, 409, 429, 502, 503, 0].filter(replyNeedsRefresh), [403, 409])
})

test('removeRequest drops the item and lowers the count by one', () => {
  const after = removeRequest(MOCK_REQUESTS, 'c-1002')
  assert.deepEqual(after.items.map((i) => i.id), ['c-1001', 'c-1003'])
  assert.equal(after.count, 2)
  assert.equal(requestsTitle(after), 'TEAMWORK · 2 to answer')
  // The input stays as it was.
  assert.equal(MOCK_REQUESTS.items.length, 3)
  assert.equal(MOCK_REQUESTS.count, 3)
})

test('removeRequest keeps a server count that is above the item count', () => {
  const items = Array.from({ length: 15 }, (_, i) => item({ id: `i${i}` }))
  const data = { ...MOCK_REQUESTS, count: 22, items }
  const after = removeRequest(data, 'i3')
  assert.equal(after.items.length, 14)
  assert.equal(after.count, 21)
  assert.equal(requestsTitle(after), 'TEAMWORK · 21 to answer (showing 14)')
})

test('removeRequest never sets the count below the item count', () => {
  const data = { ...MOCK_REQUESTS, count: 1 }
  assert.equal(removeRequest(data, 'c-1001').count, 2)
})

test('removeRequest returns the same object for an unknown id and an empty list for the last item', () => {
  assert.equal(removeRequest(MOCK_REQUESTS, 'nope'), MOCK_REQUESTS)
  const last = removeRequest({ ...MOCK_REQUESTS, count: 1, items: [item()] }, 'c-1')
  assert.deepEqual(last.items, [])
  assert.equal(last.count, 0)
})

test('the detail menu has Reply by voice, then Back to list, and each name fits 63 bytes', () => {
  assert.deepEqual([...REQUEST_MENU_NAMES], ['Reply by voice', 'Back to list'])
  for (const name of REQUEST_MENU_NAMES) assert.ok(byteLength(name) < 63, name)
})

test('the detail page lists its directions and stays within 900 characters', () => {
  assert.deepEqual(DETAIL_DIRECTIONS, ['Press: refresh', 'Tap, hold: menu', 'Double-press: back'])
  const lines = requestDetailLines(item({ text: 'lorem ipsum '.repeat(80).slice(0, 700), project: 'P'.repeat(100), task: 'T'.repeat(200), from: 'F'.repeat(50) }))
  assert.deepEqual(lines.slice(-4), ['-'.repeat(32), ...DETAIL_DIRECTIONS])
  assert.ok(lines.join('\n').length <= 900)
  // Room for a note is what main.ts takes off the limit.
  for (const room of [900, 800, 700, 500, 300]) {
    const page = requestDetailLines(item({ text: 'x'.repeat(700) }), room).join('\n')
    assert.ok(page.length <= room, `${room}: ${page.length}`)
    assert.ok(page.endsWith(`${'-'.repeat(32)}\n${DETAIL_DIRECTIONS.join('\n')}`))
  }
})
