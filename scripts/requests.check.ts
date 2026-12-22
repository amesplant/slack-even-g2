// Checks for the pure helpers in src/requests.ts and for the dashboard
// header in src/day.ts. No test library needed.
// Run: npm test   (Node 22.18 or newer runs .ts files directly)

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { byteLength, HEADER_LEFT_MAX_CHARS, headerLeft, MAX_ITEM_BYTES } from '../src/day.ts'
import { MOCK_DAY } from '../src/dayMock.ts'
import {
  ageLabel,
  MAX_REQUEST_ITEMS,
  MAX_TEXT_CHARS,
  normalizeRequests,
  requestDetailLines,
  requestLine,
  requestListLines,
  requestsMenuName,
  requestsTitle,
  wrapText,
  type TeamworkRequest,
} from '../src/requests.ts'
import { MOCK_REQUESTS } from '../src/requestsMock.ts'

function item(over: Partial<TeamworkRequest> = {}): TeamworkRequest {
  return {
    id: 'c-1', taskId: 't-1', project: 'Credit Karma', task: 'Table scroll on phones', from: 'Haley',
    at: '2026-12-16T18:20:00Z', ageDays: 5, text: 'Can you answer?', url: 'https://example.com', ...over,
  }
}

test('normalizeRequests accepts the mock answer and keeps its fields', () => {
  const n = normalizeRequests(JSON.parse(JSON.stringify(MOCK_REQUESTS)))
  assert.ok(n)
  assert.equal(n.count, 3)
  assert.equal(n.items.length, 3)
  assert.equal(n.items[0].project, 'Credit Karma')
  assert.equal(n.windowDays, 7)
})

test('normalizeRequests rejects a wrong shape', () => {
  assert.equal(normalizeRequests(null), null)
  assert.equal(normalizeRequests('text'), null)
  assert.equal(normalizeRequests({ ok: false, error: 'boom' }), null)
  assert.equal(normalizeRequests({ error: 'boom' }), null)
  assert.equal(normalizeRequests({ ok: true, items: 'no' }), null)
  assert.equal(normalizeRequests({ ok: true, items: [], warnings: 'no' }), null)
})

test('normalizeRequests fills missing lists and fields', () => {
  const n = normalizeRequests({ ok: true })
  assert.ok(n)
  assert.deepEqual(n.items, [])
  assert.deepEqual(n.warnings, [])
  assert.equal(n.count, 0)
  const partial = normalizeRequests({ ok: true, items: [{ id: 'a' }, { nope: 1 }, null, 'x'] })
  assert.ok(partial)
  assert.equal(partial.items.length, 1)
  assert.equal(partial.items[0].text, '')
  assert.equal(partial.items[0].ageDays, 0)
  assert.equal(partial.count, 1)
})

test('normalizeRequests keeps a count above the item count and lifts a low count', () => {
  assert.equal(normalizeRequests({ ok: true, count: 22, items: [{ id: 'a' }] })?.count, 22)
  assert.equal(normalizeRequests({ ok: true, count: 0, items: [{ id: 'a' }] })?.count, 1)
})

test('normalizeRequests clamps the text to 700 characters and the list to 15 items', () => {
  const long = 'word '.repeat(300)
  const n = normalizeRequests({ ok: true, items: [{ id: 'a', text: long }] })
  assert.ok(n)
  assert.ok(Array.from(n.items[0].text).length <= MAX_TEXT_CHARS)
  assert.ok(n.items[0].text.endsWith('…'))
  const short = normalizeRequests({ ok: true, items: [{ id: 'a', text: 'ok' }] })
  assert.equal(short?.items[0].text, 'ok')
  const many = normalizeRequests({ ok: true, count: 40, items: Array.from({ length: 30 }, (_, i) => ({ id: `i${i}` })) })
  assert.equal(many?.items.length, MAX_REQUEST_ITEMS)
  assert.equal(many?.count, 40)
})

test('ageLabel says "today" for 0 and "Nd" otherwise', () => {
  assert.equal(ageLabel(0), 'today')
  assert.equal(ageLabel(1), '1d')
  assert.equal(ageLabel(12), '12d')
  assert.equal(ageLabel(-3), 'today')
})

test('requestLine uses the format "Project: Title · Name · 5d"', () => {
  assert.equal(requestLine(item()), 'Credit Karma: Table scroll on phones · Haley · 5d')
  assert.equal(requestLine(item({ ageDays: 0 })), 'Credit Karma: Table scroll on phones · Haley · today')
  assert.equal(requestLine(item({ ageDays: 1, task: 'Hero' })), 'Credit Karma: Hero · Haley · 1d')
  assert.equal(requestLine(item({ ageDays: 12, task: 'Hero' })), 'Credit Karma: Hero · Haley · 12d')
})

test('requestLine shrinks the title first, then the project', () => {
  const longTitle = requestLine(item({ task: 'A very long task title that cannot fit in one list item at all' }))
  assert.ok(byteLength(longTitle) <= MAX_ITEM_BYTES)
  assert.ok(longTitle.startsWith('Credit Karma: A very long'))
  assert.ok(longTitle.includes('… · Haley · 5d'))
  const longProject = requestLine(item({ project: 'The Chan Zuckerberg Initiative Education Programs', task: 'Hero image crop' }))
  assert.ok(byteLength(longProject) <= MAX_ITEM_BYTES)
  assert.ok(longProject.includes('…: Hero'), longProject)
  assert.ok(longProject.endsWith(' · Haley · 5d'))
})

test('requestLine never passes the byte limit, with any text', () => {
  const projects = ['CZI', 'The Chan Zuckerberg Initiative Education Programs', 'プロジェクト名前がとても長い案件', 'x'.repeat(90)]
  const tasks = ['Hero', 'Table scroll on phones and tablets in landscape', 'とても長いタスクのタイトルです。これは入りません', '😀'.repeat(40)]
  const names = ['Haley', 'Marta', 'Maria Fernanda de los Angeles', '田中太郎さん', 'n'.repeat(70)]
  for (const maxBytes of [MAX_ITEM_BYTES, 40, 30]) {
    for (const project of projects) {
      for (const task of tasks) {
        for (const from of names) {
          for (const ageDays of [0, 5, 12]) {
            const line = requestLine(item({ project, task, from, ageDays }), maxBytes)
            assert.ok(byteLength(line) <= maxBytes, `${maxBytes} ${project}|${task}|${from}: ${byteLength(line)}`)
          }
        }
      }
    }
  }
})

test('requestLine does not split a multibyte character', () => {
  const line = requestLine(item({ task: 'タスク'.repeat(20) }))
  assert.ok(!line.includes('\uFFFD'))
  assert.ok(line.includes('…'))
})

test('requestLine flattens line breaks and drops an empty project', () => {
  assert.equal(requestLine(item({ task: 'Two\nlines', project: '' })), 'Two lines · Haley · 5d')
})

test('the mock requests give the expected list lines', () => {
  assert.deepEqual(requestListLines(MOCK_REQUESTS), [
    'Credit Karma: Table scroll on phones · Haley · 5d',
    'BAMPFA: Footer links on mobile · Marta · 3d',
    'CZI: Hero image crop · Priya · today',
  ])
  assert.deepEqual(requestListLines({ items: [] }), ['Nothing waiting on you.'])
})

test('requestsTitle shows the server count and the shown count', () => {
  assert.equal(requestsTitle(MOCK_REQUESTS), 'TEAMWORK · 3 to answer')
  const items = Array.from({ length: 15 }, (_, i) => item({ id: `i${i}` }))
  assert.equal(requestsTitle({ count: 22, items }), 'TEAMWORK · 22 to answer (showing 15)')
  assert.equal(requestsTitle({ count: 15, items }), 'TEAMWORK · 15 to answer')
  assert.equal(requestsTitle({ count: 0, items: [] }), 'TEAMWORK · 0 to answer')
})

test('the flyout name shows the count once it is known and fits 32 bytes', () => {
  assert.equal(requestsMenuName(null), 'Requests · Teamwork')
  assert.equal(requestsMenuName(undefined), 'Requests · Teamwork')
  assert.equal(requestsMenuName(0), 'Requests · Teamwork (0)')
  assert.equal(requestsMenuName(15), 'Requests · Teamwork (15)')
  for (const n of [null, 0, 9, 15, 100, 1000]) assert.ok(byteLength(requestsMenuName(n)) <= 32, String(n))
})

test('wrapText wraps at the width, keeps paragraphs, and cuts long words', () => {
  const lines = wrapText('one two three four five six seven eight nine ten eleven twelve', 20)
  assert.ok(lines.every((l) => l.length <= 20))
  assert.equal(lines.join(' '), 'one two three four five six seven eight nine ten eleven twelve')
  assert.deepEqual(wrapText('a\n\n\n\nb', 40), ['a', '', 'b'])
  assert.deepEqual(wrapText('x'.repeat(50), 40), ['x'.repeat(40), 'x'.repeat(10)])
  assert.deepEqual(wrapText('', 40), [])
})

test('requestDetailLines has the meta line, task line, blank line, text, rule, and directions', () => {
  const lines = requestDetailLines(item(), 900, 'America/Los_Angeles')
  assert.equal(lines[0], 'Credit Karma · Haley · Dec 16')
  assert.equal(lines[1], 'Task: Table scroll on phones')
  assert.equal(lines[2], '')
  assert.equal(lines[3], 'Can you answer?')
  assert.deepEqual(lines.slice(4), ['', '--------------------------------', 'Press: refresh', 'Tap, hold: menu', 'Double-press: back'])
})

test('requestDetailLines wraps the comment at about 40 characters', () => {
  const lines = requestDetailLines(MOCK_REQUESTS.items[0])
  for (const line of lines.slice(3, -5)) assert.ok(line.length <= 40, line)
})

test('requestDetailLines stays within 900 characters for 700 characters of text', () => {
  const long = normalizeRequests({
    ok: true,
    items: [{ id: 'a', project: 'P'.repeat(100), from: 'F'.repeat(50), task: 'T'.repeat(200), text: 'lorem ipsum '.repeat(80) }],
  })
  assert.ok(long)
  for (const text of ['lorem ipsum '.repeat(80), 'x'.repeat(700), ('abc def\n\n').repeat(100), 'あ'.repeat(700)]) {
    for (const maxChars of [900, 700, 400, 200]) {
      const page = requestDetailLines(item({ text: text.slice(0, 700) }), maxChars).join('\n')
      assert.ok(page.length <= maxChars, `${maxChars}: ${page.length}`)
    }
  }
  const page = requestDetailLines(long.items[0]).join('\n')
  assert.ok(page.length <= 900, String(page.length))
})

test('requestDetailLines cuts a comment that does not fit with "…" and keeps the directions', () => {
  const lines = requestDetailLines(item({ text: 'lorem ipsum dolor sit amet '.repeat(26).slice(0, 700) }), 300)
  assert.deepEqual(lines.slice(-5), ['', '--------------------------------', 'Press: refresh', 'Tap, hold: menu', 'Double-press: back'])
  assert.ok(lines.at(-6)?.endsWith('…'))
  assert.ok(lines.join('\n').length <= 300)
  // A text that fits has no "…".
  assert.ok(!requestDetailLines(item()).join('\n').includes('…'))
})

test('requestDetailLines handles an empty text and a bad date', () => {
  const empty = requestDetailLines(item({ text: '' }))
  assert.ok(empty.join('\n').length <= 900)
  assert.deepEqual(empty.slice(-5), ['', '--------------------------------', 'Press: refresh', 'Tap, hold: menu', 'Double-press: back'])
  assert.ok(empty.includes('(no text)'))
  assert.equal(requestDetailLines(item({ at: 'nope', text: '' }))[0], 'Credit Karma · Haley')
  assert.equal(requestDetailLines(item({ text: '   \n  ' })).includes('(no text)'), true)
})

test('requestDetailLines reads the date in the given time zone', () => {
  const late = item({ at: '2026-12-17T03:00:00Z' })
  assert.equal(requestDetailLines(late, 900, 'UTC')[0], 'Credit Karma · Haley · Dec 17')
  assert.equal(requestDetailLines(late, 900, 'America/Los_Angeles')[0], 'Credit Karma · Haley · Dec 16')
  assert.equal(requestDetailLines(late, 900, 'Not/AZone')[0], 'Credit Karma · Haley · Dec 17')
})

test('headerLeft adds the meeting and Teamwork counts only when they are above 0', () => {
  const noMeetings = { ...MOCK_DAY, needsReply: [], needsReplyCount: 0 }
  assert.equal(headerLeft(noMeetings, new Date(), 0), 'MON 21 DEC')
  assert.equal(headerLeft(MOCK_DAY, new Date(), 0), 'MON 21 DEC · 2 meetings')
  assert.equal(headerLeft(noMeetings, new Date(), 3), 'MON 21 DEC · 3 Teamwork')
  assert.equal(headerLeft(MOCK_DAY, new Date(), 3), 'MON 21 DEC · 2 mtg · 3 TW')
  assert.equal(headerLeft({ ...MOCK_DAY, needsReplyCount: 1 }, new Date(), 1), 'MON 21 DEC · 1 mtg · 1 TW')
  assert.equal(headerLeft({ ...MOCK_DAY, needsReplyCount: 1 }, new Date(), 0), 'MON 21 DEC · 1 meeting')
})

test('headerLeft never passes the width limit', () => {
  for (const today of ['2026-12-21', '2026-12-23', '2026-09-30']) {
    for (const meetings of [0, 1, 2, 10, 12]) {
      for (const teamwork of [0, 1, 3, 15, 22, 120]) {
        const text = headerLeft({ ...MOCK_DAY, today, needsReplyCount: meetings, needsReply: [] }, new Date(), teamwork)
        assert.ok(text.length <= HEADER_LEFT_MAX_CHARS, `${today} ${meetings} ${teamwork}: ${text}`)
      }
    }
  }
  assert.equal(headerLeft({ ...MOCK_DAY, needsReplyCount: 12 }, new Date(), 15), 'MON 21 DEC·12 mtg·15 TW')
})
