// Checks for the button directions at the bottom of text pages, in
// src/directions.ts and in the page builders that use it. No test library needed.
// Run: npm test   (Node 22.18 or newer runs .ts files directly)

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { MOCK_DAY } from '../src/dayMock.ts'
import { needsReplyLines, planLines } from '../src/day.ts'
import {
  cutText,
  directionsBlock,
  directionsFooter,
  directionsLines,
  HR_LINE,
  HR_STYLE,
  HR_STYLES,
  pageWithDirections,
} from '../src/directions.ts'
import {
  CONFIRM_DIRECTIONS,
  CONFIRM_MAX_CHARS,
  DETAIL_DIRECTIONS,
  requestDetailLines,
  teamworkConfirmText,
} from '../src/requests.ts'
import {
  recordingText,
  RECORDING_DIRECTIONS,
  SLACK_CONFIRM_DIRECTIONS,
  SLACK_DETAIL_DIRECTIONS,
  slackConfirmText,
  slackDetailText,
} from '../src/slackText.ts'

const RULE = '-'.repeat(32)
const MAX_TEXT_CHARS = 950 // the same limit as main.ts
const REQUEST_PAGE_MAX_CHARS = 900 // the same limit as main.ts

// True for a line that starts with a button name.
const isDirection = (line: string): boolean => /^(Press|Double-press|Tap, hold|Menu):/.test(line)

// The page ends with the rule and exactly these directions, each on its own line.
function assertEndsWith(page: string, directions: string[], label = ''): void {
  const tail = `${RULE}\n${directions.join('\n')}`
  assert.ok(page.endsWith(tail), `${label} does not end with the directions: ...${JSON.stringify(page.slice(-90))}`)
}

// No direction line holds a second direction.
function assertOneDirectionPerLine(page: string, label = ''): void {
  for (const line of page.split('\n')) {
    if (isDirection(line)) assert.ok(!line.includes(' · '), `${label}: ${line}`)
  }
}

const LONG_WORDS = 'lorem ipsum dolor sit amet '.repeat(200)

function message(over: Partial<{ kind: 'mention' | 'dm' | 'channel'; channel: string; author: string; time: string; text: string }> = {}) {
  return { kind: 'channel' as const, channel: '#credit-karma', author: 'Keith Smith', time: '2:19 PM', text: 'A few updates.', ...over }
}

function request(over: Record<string, string> = {}) {
  return {
    project: 'Credit Karma', task: 'Table scroll on phones', from: 'Haley', at: '2026-12-16T18:20:00Z',
    text: 'Can you answer?', ...over,
  }
}

test('the rule is 32 ASCII hyphens, and the box style is a second choice in the same table', () => {
  assert.equal(HR_STYLE, 'ascii')
  assert.equal(HR_LINE, RULE)
  assert.equal(HR_STYLES.ascii, RULE)
  assert.equal(HR_STYLES.box, '─'.repeat(32))
  assert.equal(HR_LINE, HR_STYLES[HR_STYLE])
  assert.ok(/^[\x20-\x7E]+$/.test(HR_LINE))
})

test('directionsBlock gives the rule, then one line for each direction in order', () => {
  assert.equal(
    directionsBlock(['Press: mark read', 'Double-press: back and clear', 'Menu: voice reply / dismiss']),
    `${RULE}\nPress: mark read\nDouble-press: back and clear\nMenu: voice reply / dismiss`,
  )
  assert.equal(directionsBlock(['Press: refresh']), `${RULE}\nPress: refresh`)
  const lines = directionsBlock(['One', 'Two']).split('\n')
  assert.deepEqual(lines, [RULE, 'One', 'Two'])
})

test('directionsFooter has no blank line before the rule, and puts status lines above the rule', () => {
  assert.equal(directionsFooter(['Press: refresh']), `\n${RULE}\nPress: refresh`)
  assert.equal(directionsFooter(['Press: refresh'], ['Updated 6:47a']), `\nUpdated 6:47a\n${RULE}\nPress: refresh`)
  assert.deepEqual(directionsLines(['A', 'B']), [RULE, 'A', 'B'])
})

test('the direction lists keep the wording and hold one direction in each entry', () => {
  assert.deepEqual(SLACK_DETAIL_DIRECTIONS, ['Press: mark read', 'Double-press: back and clear', 'Menu: voice reply / dismiss'])
  assert.deepEqual(RECORDING_DIRECTIONS, ['Press: stop and transcribe', 'Double-press: cancel'])
  assert.deepEqual(SLACK_CONFIRM_DIRECTIONS, ['Press: send', 'Double-press: cancel'])
  assert.deepEqual(CONFIRM_DIRECTIONS, ['Press: post', 'Double-press: cancel'])
  assert.deepEqual(DETAIL_DIRECTIONS, ['Press: refresh', 'Tap, hold: menu', 'Double-press: back'])
  for (const list of [SLACK_DETAIL_DIRECTIONS, RECORDING_DIRECTIONS, SLACK_CONFIRM_DIRECTIONS, CONFIRM_DIRECTIONS, DETAIL_DIRECTIONS]) {
    for (const direction of list) assert.ok(!direction.includes(' · ') && !direction.includes('\n'), direction)
  }
})

test('cutText cuts with "…" and never passes the limit', () => {
  assert.equal(cutText('abc', 3), 'abc')
  assert.equal(cutText('abcd', 3), 'ab…')
  assert.equal(cutText('abcd', 1), '…')
  assert.equal(cutText('abcd', 0), '')
  assert.equal(cutText('abcd', -5), '')
})

test('pageWithDirections cuts only the body', () => {
  const page = pageWithDirections('x'.repeat(2000), ['Press: refresh'], 300, ['Updated 6:47a'])
  assert.ok(page.length <= 300, String(page.length))
  assertEndsWith(page, ['Press: refresh'])
  assert.ok(page.includes(`…\nUpdated 6:47a\n${RULE}\n`))
  assert.equal(pageWithDirections('Short', ['Press: refresh'], 300), `Short\n${RULE}\nPress: refresh`)
  // A limit smaller than the footer leaves the whole footer and no body.
  assert.equal(pageWithDirections('Body', ['Press: refresh'], 10), `${RULE}\nPress: refresh`)
})

test('the Slack message page has the header, the message, the rule, and three directions, with no blank line before the rule', () => {
  assert.equal(
    slackDetailText(message(), '', MAX_TEXT_CHARS),
    `#credit-karma · Keith Smith · 2:19 PM\n\nA few updates.\n${RULE}\nPress: mark read\nDouble-press: back and clear\nMenu: voice reply / dismiss`,
  )
  assert.ok(slackDetailText(message(), 'Sent', MAX_TEXT_CHARS).startsWith('Sent\n\n#credit-karma'))
})

test('the Slack message page stays within the limit and keeps the directions for a very long message', () => {
  for (const text of [LONG_WORDS, 'x'.repeat(5000), 'line\n'.repeat(1000), '😀 hello '.repeat(500), '']) {
    for (const note of ['', 'Marked read. The server did not answer.']) {
      for (const channel of ['#a', '#' + 'c'.repeat(80)]) {
        const page = slackDetailText(message({ text, channel, author: 'A'.repeat(40) }), note, MAX_TEXT_CHARS)
        assert.ok(page.length <= MAX_TEXT_CHARS, `${page.length}`)
        assertEndsWith(page, SLACK_DETAIL_DIRECTIONS, 'Slack message page')
        assertOneDirectionPerLine(page, 'Slack message page')
        assert.deepEqual(page.split('\n').slice(-4), [RULE, ...SLACK_DETAIL_DIRECTIONS], 'the footer is four lines')
      }
    }
  }
  const cut = slackDetailText(message({ text: LONG_WORDS }), '', MAX_TEXT_CHARS)
  assert.ok(cut.includes('…\n' + RULE), 'a cut message ends with the ellipsis')
})

test('the recording page has two directions under the rule', () => {
  const page = recordingText(MAX_TEXT_CHARS)
  assert.equal(page, `● Recording… speak now.\n${RULE}\nPress: stop and transcribe\nDouble-press: cancel`)
  assert.ok(page.length <= MAX_TEXT_CHARS)
})

test('the send confirm page cuts only a long transcript and keeps the directions', () => {
  assert.equal(
    slackConfirmText('Sounds good.', MAX_TEXT_CHARS),
    `Send this reply?\n\n“Sounds good.”\n${RULE}\nPress: send\nDouble-press: cancel`,
  )
  for (const transcript of ['y'.repeat(2000), LONG_WORDS, '😀'.repeat(2000), 'one\n\ntwo   three '.repeat(300)]) {
    const page = slackConfirmText(transcript, MAX_TEXT_CHARS)
    assert.ok(page.length <= MAX_TEXT_CHARS, `${page.length}`)
    assertEndsWith(page, SLACK_CONFIRM_DIRECTIONS, 'send confirm page')
    assert.ok(page.includes('…”\n' + RULE), 'a cut transcript ends with the ellipsis inside the quotes')
  }
  assert.ok(slackConfirmText('one\n\ntwo   three', MAX_TEXT_CHARS).includes('“one two three”'))
})

test('the Teamwork request page keeps the rule and three directions after a long comment', () => {
  for (const text of [LONG_WORDS.slice(0, 700), 'x'.repeat(700), 'abc def\n\n'.repeat(100)]) {
    for (const room of [REQUEST_PAGE_MAX_CHARS, 800, 400]) {
      const lines = requestDetailLines(request({ text, project: 'P'.repeat(100), task: 'T'.repeat(200), from: 'F'.repeat(50) }), room, 'UTC')
      const page = lines.join('\n')
      assert.ok(page.length <= room, `${room}: ${page.length}`)
      assertEndsWith(page, DETAIL_DIRECTIONS, 'Teamwork request page')
      assertOneDirectionPerLine(page, 'Teamwork request page')
      assert.deepEqual(lines.slice(-4), [RULE, ...DETAIL_DIRECTIONS], 'the footer is four lines')
      assert.ok(lines[0].length <= 40 && lines[1].length <= 40, 'each head line is one display line')
      assert.ok(!page.includes('Updated'), 'the page shows no update time')
      // The rule follows the comment directly.
      assert.notEqual(lines.at(-5), '')
    }
  }
})

test('the Teamwork request page has a two line head, then the comment, then the footer', () => {
  assert.equal(
    requestDetailLines(request(), 900, 'UTC').join('\n'),
    `Credit Karma · Table scroll on phones\nHaley · Dec 16\nCan you answer?\n${RULE}\nPress: refresh\nTap, hold: menu\nDouble-press: back`,
  )
  // With a comment of three lines, the page has 2 + 3 + 4 = 9 lines.
  const three = requestDetailLines(request({ text: 'one\ntwo\nthree' }), 900, 'UTC')
  assert.equal(three.length, 9)
})

test('the Teamwork confirm page keeps the directions for a 2000 character transcript', () => {
  for (const transcript of ['z'.repeat(2000), LONG_WORDS.slice(0, 2000), '😀'.repeat(2000), 'あ'.repeat(2000)]) {
    const page = teamworkConfirmText({ task: 'Table scroll on phones', from: 'Haley' }, transcript)
    assert.ok(page.length <= CONFIRM_MAX_CHARS, `${page.length}`)
    assertEndsWith(page, CONFIRM_DIRECTIONS, 'Teamwork confirm page')
    assertOneDirectionPerLine(page, 'Teamwork confirm page')
    assert.ok(page.includes('more characters)\n' + RULE))
  }
  assert.equal(
    teamworkConfirmText({ task: 'Table scroll on phones', from: 'Haley' }, "Let's stack the columns on phones."),
    `Reply to Haley on "Table scroll on phones":\n\nLet's stack the columns on phones.\n${RULE}\nPress: post\nDouble-press: cancel`,
  )
})

test('My day pages keep the rule and the direction when the lines use the room that the footer leaves', () => {
  // main.ts gives the body what MAX_TEXT_CHARS leaves after the footer.
  const status = ['Updated 6:47a (old)', 'Refreshing is slow today']
  const room = MAX_TEXT_CHARS - directionsFooter(['Press: refresh'], status).length
  const events = Array.from({ length: 80 }, (_, i) => ({
    ...MOCK_DAY.day.events[0],
    title: `Planning meeting number ${i}`,
    start: `${String(8 + (i % 10)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`,
  }))
  const plan = planLines({ day: { ...MOCK_DAY.day, events }, timeZone: MOCK_DAY.timeZone }, room).join('\n')
  const needsReply = Array.from({ length: 80 }, (_, i) => ({ ...MOCK_DAY.needsReply[0], title: `Long meeting title number ${i}` }))
  const reply = needsReplyLines({ needsReply, needsReplyCount: 80, timeZone: MOCK_DAY.timeZone }, room).join('\n')
  for (const body of [plan, reply]) {
    const page = pageWithDirections(body, ['Press: refresh'], MAX_TEXT_CHARS, status)
    assert.ok(page.length <= MAX_TEXT_CHARS, String(page.length))
    assert.equal(page, `${body}\n${status.join('\n')}\n${RULE}\nPress: refresh`, 'the body is not cut at all')
  }
})

test('no source file builds a line with two directions', () => {
  const dir = new URL('../src/', import.meta.url)
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    const text = readFileSync(new URL(name, dir), 'utf8')
    assert.ok(!/(Press|Double-press|Tap, hold|Menu): [^\n'`]* · (Press|Double-press|Tap, hold|Menu):/.test(text), `${name} has two directions on one line`)
    assert.ok(!/ · Press: /.test(text), `${name} puts a status before a direction on one line`)
  }
})
