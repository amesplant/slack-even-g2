// Checks for the pure helpers in src/day.ts. No test library needed.
// Run: npm test   (Node 22.18 or newer runs .ts files directly)

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BAR_STYLE,
  BAR_STYLES,
  barCells,
  type BarStyle,
  byteLength,
  detailLines,
  fitBytes,
  fmtHours,
  footerLeft,
  footerRight,
  headerLeft,
  headerRight,
  isLeaveDay,
  isRowVisible,
  MAX_ITEM_BYTES,
  needsReplyCountOf,
  needsReplyLines,
  normalizeDay,
  planLines,
  progressBar,
  replyNotice,
  rowLine,
  rsvpMark,
  todayBarLine,
  visibleRows,
  warningLine,
  type DayResponse,
  type DayRow,
} from '../src/day.ts'
import { MOCK_DAY } from '../src/dayMock.ts'

function row(over: Partial<DayRow>): DayRow {
  return {
    id: 'x', label: 'Project', group: 'project', target: 4, kind: 'allocated',
    logged: 1, remaining: 3, loggedToday: 0, daily: [], ...over,
  }
}

function day(over: Partial<DayResponse> = {}): DayResponse {
  return { ...structuredClone(MOCK_DAY), ...over }
}

test('fmtHours rounds half up to one decimal and never shows -0', () => {
  assert.equal(fmtHours(0.25), '0.3')
  assert.equal(fmtHours(1.05), '1.1')
  assert.equal(fmtHours(31.94), '31.9')
  assert.equal(fmtHours(6.4), '6.4')
  assert.equal(fmtHours(7.36), '7.4')
  assert.equal(fmtHours(0), '0')
  assert.equal(fmtHours(-0.04), '0')
  assert.equal(fmtHours(-1.25), '-1.3')
})

test('fmtHours drops ".0" from a whole number', () => {
  assert.equal(fmtHours(0), '0')
  assert.equal(fmtHours(1), '1')
  assert.equal(fmtHours(9), '9')
  assert.equal(fmtHours(16), '16')
  assert.equal(fmtHours(120), '120')
  assert.equal(fmtHours(100), '100')
  assert.equal(fmtHours(-4), '-4')
})

test('fmtHours drops ".0" after rounding, and keeps real decimals', () => {
  assert.equal(fmtHours(1.04), '1')
  assert.equal(fmtHours(2.96), '3')
  assert.equal(fmtHours(7.4), '7.4')
  assert.equal(fmtHours(0.5), '0.5')
  assert.equal(fmtHours(10.1), '10.1')
})

test('fmtHours prints 0, not -0, for a small negative value and for -0', () => {
  assert.equal(fmtHours(-0.04), '0')
  assert.equal(fmtHours(-0.049), '0')
  assert.equal(fmtHours(-0), '0')
})

test('fmtHours rounds 1.25 to 1.3 and 7.75 to 7.8', () => {
  assert.equal(fmtHours(1.25), '1.3')
  assert.equal(fmtHours(7.75), '7.8')
  assert.equal(fmtHours(0.05), '0.1')
})

test('fmtHours rounds every two-decimal value that ends in 5 up, with no float errors', () => {
  for (let i = 0; i <= 3200; i++) {
    const value = (i * 10 + 5) / 100 // 0.05, 0.15, ... 320.05
    const expected = ((i + 1) / 10).toFixed(1).replace(/\.0$/, '')
    assert.equal(fmtHours(value), expected, String(value))
  }
})

test('fmtHours shows -- for a missing value', () => {
  assert.equal(fmtHours(null), '--')
  assert.equal(fmtHours(undefined), '--')
  assert.equal(fmtHours(Number.NaN), '--')
})

test('fitBytes keeps text that fits', () => {
  assert.equal(fitBytes('BAMPFA', 10), 'BAMPFA')
})

test('fitBytes cuts ASCII to the byte limit and adds an ellipsis', () => {
  const out = fitBytes('abcdefghij', 6)
  assert.ok(byteLength(out) <= 6)
  assert.ok(out.endsWith('…'))
})

test('fitBytes never splits a multi-byte character', () => {
  const out = fitBytes('████████████', 10) // each block is 3 bytes
  assert.ok(byteLength(out) <= 10)
  assert.equal(out, '██…')
  const emoji = fitBytes('😀😀😀😀', 9) // each emoji is 4 bytes
  assert.ok(byteLength(emoji) <= 9)
  assert.ok(!emoji.includes('\uFFFD'))
})

test('the default bar style is solid-outline, with 8 cells (ascii keeps 10)', () => {
  assert.equal(BAR_STYLE, 'solid-outline')
  assert.equal(barCells(BAR_STYLE), 8)
  assert.equal(barCells('ascii'), 10)
  assert.equal(progressBar(4, 16), '■■□□□□□□')
})

test('the default bar draws ■ and □ for 0, partial, and full', () => {
  assert.equal(progressBar(0, 16), '□□□□□□□□')
  assert.equal(progressBar(8, 16), '■■■■□□□□')
  assert.equal(progressBar(5, 16), '■■■□□□□□')
  assert.equal(progressBar(16, 16), '■■■■■■■■')
  assert.equal(progressBar(20, 16), '■■■■■■■■')
  assert.equal(progressBar(0.1, 16), '■□□□□□□□')
  assert.equal(progressBar(null, 16), '□□□□□□□□')
  assert.equal(byteLength(progressBar(8, 16)), 24)
})

test('progressBar ascii fills in proportion and clamps', () => {
  assert.equal(progressBar(0, 16, 'ascii'), '[..........]')
  assert.equal(progressBar(8, 16, 'ascii'), '[#####.....]')
  assert.equal(progressBar(20, 16, 'ascii'), '[##########]')
})

test('progressBar ascii shows one cell for any logged time, none for null', () => {
  assert.equal(progressBar(0.1, 16, 'ascii'), '[#.........]')
  assert.equal(progressBar(null, 16, 'ascii'), '[..........]')
  assert.equal(progressBar(2, null, 'ascii'), '[..........]')
})

test('progressBar block shows empty, partial, and full bars', () => {
  assert.equal(progressBar(0, 16, 'block'), '░░░░░░░░')
  assert.equal(progressBar(8, 16, 'block'), '████░░░░')
  assert.equal(progressBar(5, 16, 'block'), '███░░░░░')
  assert.equal(progressBar(16, 16, 'block'), '████████')
})

test('progressBar block clamps a logged value above the target', () => {
  assert.equal(progressBar(20, 16, 'block'), '████████')
  assert.equal(progressBar(5.5, 4, 'block'), '████████')
})

test('progressBar block shows one cell for any logged time', () => {
  assert.equal(progressBar(0.1, 16, 'block'), '█░░░░░░░')
  assert.equal(progressBar(0.25, 1.5, 'block'), '█░░░░░░░')
})

test('progressBar block shows an empty bar for a null or missing target', () => {
  assert.equal(progressBar(null, 16, 'block'), '░░░░░░░░')
  assert.equal(progressBar(2, null, 'block'), '░░░░░░░░')
  assert.equal(progressBar(2, 0, 'block'), '░░░░░░░░')
})

test('a block bar is 24 bytes and an ascii bar is 12 bytes', () => {
  assert.equal(byteLength(progressBar(8, 16, 'block')), 24)
  assert.equal(byteLength(progressBar(8, 16, 'ascii')), 12)
})

test('rowLine formats name, hours, bar, and hours left', () => {
  const line = rowLine(row({ label: 'BAMPFA', target: 16, logged: 0, remaining: 16 }), 'ascii')
  assert.equal(line, 'BAMPFA 0/16 [..........] 16 left')
})

test('rowLine formats a block row with the 8-cell bar', () => {
  const line = rowLine(row({ label: 'BAMPFA', target: 16, logged: 0, remaining: 16 }), 'block')
  assert.equal(line, 'BAMPFA 0/16 ░░░░░░░░ 16 left')
})

test('rowLine uses the default bar when no style is given', () => {
  const line = rowLine(row({ label: 'BAMPFA', target: 16, logged: 0, remaining: 16 }))
  assert.equal(line, 'BAMPFA 0/16 □□□□□□□□ 16 left')
  assert.equal(line, rowLine(row({ label: 'BAMPFA', target: 16, logged: 0, remaining: 16 }), BAR_STYLE))
  assert.equal(byteLength(line), 'BAMPFA 0/16  16 left'.length + 24)
  assert.ok(byteLength(line) <= MAX_ITEM_BYTES)
})

test('a partly filled row line uses ■ and □, and stays within 63 bytes and 63 characters', () => {
  const line = rowLine(row({ label: 'x'.repeat(80), target: 16, logged: 12.5, remaining: 3.5 }))
  assert.ok(line.includes('■■■■■■□□'))
  assert.ok(!line.includes('█') && !line.includes('░'))
  assert.ok(byteLength(line) <= MAX_ITEM_BYTES)
  assert.ok(line.length <= MAX_ITEM_BYTES)
})

test('rowLine shows whole and decimal hours side by side', () => {
  assert.equal(
    rowLine(row({ label: 'Credit Karma', target: 4, logged: 1, remaining: 3 })),
    'Credit Karma 1/4 ■■□□□□□□ 3 left',
  )
  assert.equal(
    rowLine(row({ label: 'CZI', target: 7.36, logged: 0, remaining: 7.36 })),
    'CZI 0/7.4 □□□□□□□□ 7.4 left',
  )
  assert.equal(
    rowLine(row({ label: 'Company/Internal', kind: 'planned', target: 1.5, logged: 0.25, remaining: 1.25 })),
    'Company/Internal 0.3/1.5 ■□□□□□□□ 1.3 left',
  )
})

test('rowLine says "0 left" and not "0 over" when the overage rounds to zero', () => {
  const line = rowLine(row({ label: 'Edge', target: 4, logged: 4.04, remaining: -0.04 }), 'ascii')
  assert.equal(line, 'Edge 4/4 [##########] 0 left')
})

test('rowLine shows -- when logged is null', () => {
  const line = rowLine(row({ label: 'CZI', target: 6.4, logged: null, remaining: null }), 'ascii')
  assert.equal(line, 'CZI --/6.4 [..........]')
})

test('rowLine says "over" when a project passes its target', () => {
  const line = rowLine(row({ label: 'Over', target: 4, logged: 5.5, remaining: -1.5 }), 'ascii')
  assert.ok(line.endsWith('1.5 over'))
})

test('rowLine adds "planned" only when there is room', () => {
  const short = rowLine(row({ label: 'Internal', kind: 'planned', target: 4, logged: 0.3, remaining: 3.7 }), 'ascii')
  assert.ok(short.endsWith(' planned'))
  const long = rowLine(
    row({ label: 'Company/Internal', kind: 'planned', target: 4, logged: 0.3, remaining: 3.7 }),
    'block',
  )
  assert.ok(!long.endsWith('planned'))
})

test('rowLine never passes 63 bytes, in either bar style', () => {
  const labels = ['A', 'Credit Karma', 'CZI (3 projects)', 'Ünïcödé Prøjéct Námé', 'プロジェクト名前が長い案件', 'x'.repeat(80)]
  for (const style of ['ascii', 'block'] as const) {
    for (const label of labels) {
      for (const kind of ['allocated', 'planned'] as const) {
        const line = rowLine(row({ label, kind, target: 16, logged: 12.5, remaining: 3.5 }), style)
        assert.ok(byteLength(line) <= MAX_ITEM_BYTES, `${style} ${kind} ${label}: ${byteLength(line)} bytes`)
      }
    }
  }
})

test('rowLine keeps the numbers when it cuts a long label', () => {
  const line = rowLine(row({ label: 'x'.repeat(80), target: 16, logged: 12.5, remaining: 3.5 }), 'block')
  assert.ok(line.endsWith(' 12.5/16 ██████░░ 3.5 left'))
  assert.ok(line.includes('…'))
})

test('rowLine worst case: a long label, a 16 target, and "over" text fit in 63 bytes', () => {
  const line = rowLine(row({ label: 'CZI (3 projects)', target: 16, logged: 20, remaining: -4 }), 'block')
  assert.ok(byteLength(line) <= MAX_ITEM_BYTES, String(byteLength(line)))
  assert.equal(line, 'CZI (3 projects) 20/16 ████████ 4 over')
})

test('rowLine worst case with decimals: 100.5/100.5 and "over" text fit in 63 bytes', () => {
  const r = row({ label: 'CZI (3 projects)', target: 100.5, logged: 120.5, remaining: -20.5 })
  const line = rowLine(r, 'block')
  assert.ok(byteLength(line) <= MAX_ITEM_BYTES, String(byteLength(line)))
  assert.equal(line, 'CZI (3 projects) 120.5/100.5 ████████ 20.5 over')
})

test('rowLine cuts the label to 6 characters before it drops the left text', () => {
  // The hours, bar, and "over" text take 41 bytes, so a 49-byte limit leaves 8 for the label.
  const r = row({ label: 'Credit Karma', target: 100, logged: 120, remaining: -20 })
  const line = rowLine(r, 'block', 49)
  assert.equal(line, 'Credi… 120/100 ████████ 20 over')
  assert.ok(byteLength(line) <= 49)
})

test('rowLine drops the left text before it cuts the label below 6 characters', () => {
  // One byte less leaves 7 bytes for the label. The line drops "over" and keeps the label.
  const r = row({ label: 'Credit Karma', target: 100, logged: 120, remaining: -20 })
  const line = rowLine(r, 'block', 48)
  assert.equal(line, 'Credit Karma 120/100 ████████')
  assert.ok(byteLength(line) <= 48)
})

test('rowLine keeps more of a long label now that whole hours are shorter', () => {
  // "0/16" and "16 left" are 4 bytes shorter than "0.0/16.0" and "16.0 left" were.
  const line = rowLine(row({ label: 'x'.repeat(80), target: 16, logged: 0, remaining: 16 }), 'block')
  assert.equal(byteLength(line), MAX_ITEM_BYTES)
  assert.ok(line.endsWith(' 0/16 ░░░░░░░░ 16 left'))
  assert.equal(line.indexOf('…'), 63 - byteLength(' 0/16 ░░░░░░░░ 16 left') - 3)
})

test('rowLine never passes a small byte limit, with any label', () => {
  for (const maxBytes of [30, 36, 40, 46, 52]) {
    for (const label of ['CZI (3 projects)', 'プロジェクト名前が長い案件', 'x'.repeat(80)]) {
      const line = rowLine(row({ label, target: 16, logged: 20, remaining: -4 }), 'block', maxBytes)
      assert.ok(byteLength(line) <= maxBytes, `${maxBytes} ${label}: ${byteLength(line)}`)
    }
  }
})

test('every row in the mock fits in one list item with the default bar', () => {
  for (const r of MOCK_DAY.rows) {
    assert.ok(byteLength(rowLine(r)) <= MAX_ITEM_BYTES, r.label)
  }
  assert.equal(BAR_STYLE, 'solid-outline')
})

test('headerLeft shows weekday, day, and month in capitals', () => {
  assert.equal(headerLeft({ ...MOCK_DAY, needsReply: [], needsReplyCount: 0 }), 'MON 21 DEC')
})

test('headerLeft adds the meeting count only when it is above 0', () => {
  assert.equal(headerLeft(MOCK_DAY), 'MON 21 DEC · 2 meetings')
  assert.equal(headerLeft({ ...MOCK_DAY, needsReplyCount: 0, needsReply: [] }), 'MON 21 DEC')
})

test('headerRight shows week hours', () => {
  assert.equal(headerRight(MOCK_DAY), 'Week 1.3 / 31.9h')
})

test('footerLeft shows today and hours to go, or "Today off"', () => {
  assert.equal(footerLeft(MOCK_DAY), 'Today 1.3h · 7.7h to go')
  const off = day({ day: { ...MOCK_DAY.day, working: false } })
  assert.equal(footerLeft(off), 'Today off')
})

test('footerLeft ends with ! for a warning when there is no third line', () => {
  const warned = day({ warnings: ['Hours older than 2h'] })
  assert.equal(footerLeft(warned, { bangForWarning: true }), 'Today 1.3h · 7.7h to go !')
  assert.equal(footerLeft(warned, { bangForWarning: false }), 'Today 1.3h · 7.7h to go')
})

test('footerRight shows the update time in the snapshot time zone', () => {
  assert.equal(footerRight(MOCK_DAY), 'Updated 6:47a')
  const pm = day({ hoursAt: '2026-12-21T21:05:00Z' }) // 1:05 pm in Los Angeles
  assert.equal(footerRight(pm), 'Updated 1:05p')
})

test('footerRight adds (old) for stale data or an older-hours warning', () => {
  assert.equal(footerRight(day({ stale: true })), 'Updated 6:47a (old)')
  assert.equal(footerRight(day({ warnings: ['Hours are older than the last sync'] })), 'Updated 6:47a (old)')
  assert.equal(footerRight(day({ warnings: ['Calendar skipped'] })), 'Updated 6:47a')
})

test('footerRight shows Offline, Not set up, and Updating states', () => {
  assert.equal(footerRight(MOCK_DAY, { freshness: 'offline' }), 'Offline')
  assert.equal(footerRight(MOCK_DAY, { freshness: 'notConfigured' }), 'Not set up')
  assert.equal(footerRight(MOCK_DAY, { freshness: 'loading' }), 'Updating… 6:47a')
  assert.equal(footerRight(day({ hoursAt: null })), 'Updated --')
})

test('warningLine returns the first warning, cut to fit', () => {
  assert.equal(warningLine({ warnings: [] }), null)
  assert.equal(warningLine({ warnings: ['one', 'two'] }), 'one')
  const cut = warningLine({ warnings: ['w'.repeat(100)] }, 20)
  assert.equal(cut?.length, 20)
  assert.ok(cut?.endsWith('…'))
})

test('detailLines lists every day, including 0 hours and leave days', () => {
  const lines = detailLines(MOCK_DAY.rows[1], MOCK_DAY)
  assert.equal(lines[0], 'Credit Karma')
  assert.ok(lines.includes('Target 4h'))
  assert.ok(lines.includes('Logged 1h'))
  assert.ok(lines.includes('Remaining 3h'))
  assert.ok(lines.includes('Mon 21  1h'))
  assert.ok(lines.includes('Tue 22  0h'))
  assert.ok(lines.includes('Fri 25  leave'))
  assert.equal(lines.at(-1), 'Total 1h')
})

test('detailLines hides Saturday and Sunday with no hours, and always lists Monday to Friday', () => {
  const lines = detailLines(MOCK_DAY.rows[1], MOCK_DAY)
  assert.ok(!lines.some((l) => l.startsWith('Sat') || l.startsWith('Sun')))
  for (const d of ['Mon 21', 'Tue 22', 'Wed 23', 'Thu 24', 'Fri 25']) {
    assert.ok(lines.some((l) => l.startsWith(d)), d)
  }
})

test('detailLines shows a weekend day only when it has hours above 0', () => {
  const r = row({
    label: 'Weekend work',
    daily: [
      { date: '2026-12-25', logged: 0 },
      { date: '2026-12-26', logged: 2 },
      { date: '2026-12-27', logged: 0 },
    ],
  })
  const lines = detailLines(r, { leaveDates: ['2026-12-25'] })
  assert.ok(lines.includes('Fri 25  leave'))
  assert.ok(lines.includes('Sat 26  2h'))
  assert.ok(!lines.some((l) => l.startsWith('Sun')))
})

test('a Monday to Friday day with 0 hours still shows 0h', () => {
  const lines = detailLines(MOCK_DAY.rows[0], MOCK_DAY)
  assert.ok(lines.includes('Wed 23  0h'))
})

test('isRowVisible hides a row with no target and no hours, and keeps one with logged hours', () => {
  assert.equal(isRowVisible({ target: 0, logged: 0 }), false)
  assert.equal(isRowVisible({ target: null, logged: null }), false)
  assert.equal(isRowVisible({ target: 0, logged: null }), false)
  assert.equal(isRowVisible({ target: null, logged: 0 }), false)
  assert.equal(isRowVisible({ target: 0, logged: 0.5 }), true)
  assert.equal(isRowVisible({ target: null, logged: 0.5 }), true)
  assert.equal(isRowVisible({ target: 1.5, logged: 0 }), true)
  assert.equal(isRowVisible({ target: 16, logged: null }), true)
})

test('visibleRows drops only the empty row in the mock, and the totals stay as sent', () => {
  assert.equal(MOCK_DAY.rows.length, 6)
  const labels = visibleRows(MOCK_DAY).map((r) => r.label)
  assert.deepEqual(labels, ['BAMPFA', 'Credit Karma', 'CZI (3 projects)', 'Company/Internal', 'Investments'])
  assert.equal(headerRight(MOCK_DAY), 'Week 1.3 / 31.9h')
})

test('isLeaveDay reads leaveDates and the per-day flag', () => {
  assert.equal(isLeaveDay({ leaveDates: ['2026-12-25'] }, { date: '2026-12-25' }), true)
  assert.equal(isLeaveDay({}, { date: '2026-12-25', leave: true }), true)
  assert.equal(isLeaveDay({ leaveDates: ['2026-12-25'] }, { date: '2026-12-24' }), false)
})

test('detailLines shows -- for a null day and a missing total', () => {
  const r = row({ label: 'CZI', target: null, logged: null, remaining: null, daily: [{ date: '2026-12-22', logged: null }] })
  const lines = detailLines(r, {})
  assert.ok(lines.includes('Target --h'))
  assert.ok(lines.includes('Remaining --'))
  assert.ok(lines.includes('Tue 22  --h'))
  assert.equal(lines.at(-1), 'Total --h')
})

test('rsvpMark marks needsAction with ? and tentative with ~', () => {
  assert.equal(rsvpMark('needsAction'), '?')
  assert.equal(rsvpMark('tentative'), '~')
  assert.equal(rsvpMark('accepted'), '')
  assert.equal(rsvpMark(undefined), '')
})

test('planLines marks events by answer and sorts by time', () => {
  const lines = planLines(MOCK_DAY)
  assert.equal(lines[0], 'Hours left today: 7.7h')
  assert.ok(lines.includes('09:30 Team sync'))
  assert.ok(lines.includes('~ 13:00 Credit Karma check-in'))
  assert.ok(lines.includes('? 15:00 Brand workshop'))
  assert.ok(lines.indexOf('09:30 Team sync') < lines.indexOf('? 15:00 Brand workshop'))
})

test('planLines puts a bar line under the hours left on a working day', () => {
  const lines = planLines(MOCK_DAY)
  assert.equal(lines[0], 'Hours left today: 7.7h')
  assert.equal(lines[1], 'Today 1.3/9 ■□□□□□□□')
  assert.equal(lines[2], '')
})

test('planLines shows a partly filled bar for half the planned hours', () => {
  const half = day({ day: { ...MOCK_DAY.day, loggedHours: 4.5, hoursLeft: 4.5 } })
  assert.equal(planLines(half)[1], 'Today 4.5/9 ■■■■□□□□')
})

test('planLines shows no bar on a day off', () => {
  const off = planLines(day({ day: { ...MOCK_DAY.day, working: false } }))
  assert.equal(off[0], 'Today off')
  assert.equal(off[1], '')
  assert.ok(!off.some((l) => l.includes('□') || l.includes('■')))
})

test('planLines shows no bar when logged or left hours are null', () => {
  for (const over of [{ loggedHours: null }, { hoursLeft: null }, { loggedHours: null, hoursLeft: null }]) {
    const lines = planLines(day({ day: { ...MOCK_DAY.day, ...over } }))
    assert.equal(lines[1], '', JSON.stringify(over))
    assert.ok(!lines.some((l) => l.includes('□') || l.includes('■')))
  }
})

test('todayBarLine skips planned hours of 0 or less, and honors the ascii style', () => {
  assert.equal(todayBarLine({ working: true, loggedHours: 0, hoursLeft: 0 }), null)
  assert.equal(todayBarLine({ working: true, loggedHours: 2, hoursLeft: -3 }), null)
  assert.equal(todayBarLine({ working: true, loggedHours: 0, hoursLeft: 8 }), 'Today 0/8 □□□□□□□□')
  assert.equal(todayBarLine({ working: true, loggedHours: 4, hoursLeft: 4 }, 'ascii'), 'Today 4/8 [#####.....]')
})

test("the Today's Plan bar line uses the default bar and stays within 63 bytes and 900 characters", () => {
  const full = todayBarLine({ working: true, loggedHours: 12.5, hoursLeft: 87.5 })
  assert.equal(full, 'Today 12.5/100 ■□□□□□□□')
  const half = todayBarLine({ working: true, loggedHours: 4.5, hoursLeft: 4.5 })
  assert.equal(half, 'Today 4.5/9 ■■■■□□□□')
  const done = todayBarLine({ working: true, loggedHours: 9, hoursLeft: 0 })
  assert.equal(done, 'Today 9/9 ■■■■■■■■')
  for (const l of [full, half, done]) {
    assert.ok(l && byteLength(l) <= MAX_ITEM_BYTES && l.length <= 900, String(l))
  }
})

test('planLines counts the bar line against the character limit', () => {
  const events = Array.from({ length: 60 }, (_, i) => ({
    date: '2026-12-21', start: `${String(8 + Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}`,
    end: '', title: `Meeting number ${i} with a long title`, category: '',
  }))
  for (const limit of [200, 400, 900]) {
    const lines = planLines(day({ day: { ...MOCK_DAY.day, events } }), limit)
    assert.ok(lines.join('\n').length <= limit, `${limit}: ${lines.join('\n').length}`)
    assert.equal(lines[1], 'Today 1.3/9 ■□□□□□□□')
    assert.ok(lines.at(-1)?.startsWith('+'))
  }
})

test('planLines reads ISO times in the snapshot time zone', () => {
  const d = day({
    day: { ...MOCK_DAY.day, events: [{ date: '2026-12-21', start: '2026-12-21T17:30:00Z', end: '', title: 'Sync', category: '' }] },
  })
  assert.ok(planLines(d).includes('09:30 Sync'))
})

test('planLines stops at the character limit and counts what it left out', () => {
  const events = Array.from({ length: 60 }, (_, i) => ({
    date: '2026-12-21', start: `${String(8 + Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}`,
    end: '', title: `Meeting number ${i} with a long title`, category: '',
  }))
  const lines = planLines(day({ day: { ...MOCK_DAY.day, events } }), 400)
  assert.ok(lines.join('\n').length <= 400)
  assert.ok(lines.at(-1)?.startsWith('+'))
})

test('planLines says so when today is off or empty', () => {
  assert.equal(planLines(day({ day: { ...MOCK_DAY.day, working: false, events: [] } }))[0], 'Today off')
  assert.ok(planLines(day({ day: { ...MOCK_DAY.day, events: [] } })).includes('No events today.'))
})

test('replyNotice shows the count, and nothing for 0 or a missing field', () => {
  assert.equal(replyNotice(MOCK_DAY), '2 to reply')
  assert.equal(replyNotice({ needsReply: [], needsReplyCount: 0 }), null)
  assert.equal(replyNotice({}), null)
  assert.equal(needsReplyCountOf({ needsReply: [{ date: '', start: '', end: '', title: '' }] }), 1)
})

test('needsReplyLines lists meetings as "Tue 22 13:00 Title" and ends with the note', () => {
  const lines = needsReplyLines(MOCK_DAY)
  assert.equal(lines[0], 'Meetings to reply to (2)')
  assert.ok(lines.includes('Mon 21 15:00 Brand workshop'))
  assert.ok(lines.includes('Tue 22 13:00 CZI kickoff'))
  assert.equal(lines.at(-1), 'Reply in Google Calendar')
})

test('needsReplyLines counts meetings that do not fit', () => {
  const needsReply = Array.from({ length: 10 }, (_, i) => ({
    date: '2026-12-22', start: `${String(9 + i).padStart(2, '0')}:00`, end: '', title: `Long meeting title number ${i}`,
  }))
  const lines = needsReplyLines({ needsReply, needsReplyCount: 14, timeZone: 'America/Los_Angeles' }, 200)
  assert.ok(lines.join('\n').length <= 200)
  assert.ok(lines.some((l) => /^\+\d+ more$/.test(l)))
  assert.equal(lines.at(-1), 'Reply in Google Calendar')
})

const ALL_STYLES = Object.keys(BAR_STYLES) as BarStyle[]

test('every bar style gives the right filled and empty counts for 0, partial, and full', () => {
  for (const style of ALL_STYLES) {
    const { filled, empty, cells, framed } = BAR_STYLES[style]
    const cut = (bar: string) => (framed ? bar.slice(1, -1) : bar)
    const count = (bar: string, glyph: string) => cut(bar).split(glyph).length - 1
    const cases: [number, number][] = [
      [0, 0],
      [Math.round(cells / 2), 8],
      [cells, 16],
    ]
    for (const [want, target] of cases) {
      const bar = progressBar((want / cells) * target, target, style)
      assert.equal(count(bar, filled), want, `${style} filled at ${want}`)
      assert.equal(count(bar, empty), cells - want, `${style} empty at ${want}`)
    }
    assert.equal(barCells(style), cells)
  }
})

test('every bar style keeps one cell for any logged time, and none for a null value', () => {
  for (const style of ALL_STYLES) {
    const { filled, empty, cells } = BAR_STYLES[style]
    const one = progressBar(0.1, 16, style).split(filled).length - 1
    assert.equal(one, 1, `${style} shows one cell`)
    const none = progressBar(null, 16, style).split(empty).length - 1
    assert.equal(none, cells, `${style} shows no filled cell`)
  }
})

test('every block glyph is 3 bytes, and every non-ascii style has 8 cells', () => {
  for (const style of ALL_STYLES) {
    if (style === 'ascii') continue
    const { filled, empty, cells } = BAR_STYLES[style]
    assert.equal(byteLength(filled), 3, `${style} filled`)
    assert.equal(byteLength(empty), 3, `${style} empty`)
    assert.equal(cells, 8, `${style} cells`)
  }
})

test('rowLine stays within 63 bytes for every bar style on the worst-case row', () => {
  const labels = ['CZI (3 projects)', 'x'.repeat(80), 'プロジェクト名前が長い案件']
  const worst = [
    { target: 100.5, logged: 120.5, remaining: -20.5 },
    { target: 16, logged: 12.5, remaining: 3.5 },
  ]
  for (const style of ALL_STYLES) {
    for (const label of labels) {
      for (const hours of worst) {
        const line = rowLine(row({ label, ...hours }), style)
        assert.ok(byteLength(line) <= MAX_ITEM_BYTES, `${style} ${label}: ${byteLength(line)} bytes`)
      }
    }
  }
})

test('the flyout item "Needs reply (10)" fits the 32-byte menu limit', () => {
  for (const name of ['Needs reply (10)', 'Requests · Teamwork (15)', 'Refresh hours now', 'Inbox · Slack']) {
    assert.ok(byteLength(name) <= 32, name)
  }
})

test('normalizeDay fills missing lists and rejects bad input', () => {
  assert.equal(normalizeDay(null), null)
  assert.equal(normalizeDay({ rows: 'no' }), null)
  const n = normalizeDay({ rows: [{ id: 'a', label: 'A' }], day: { date: '2026-12-21' }, totals: {} })
  assert.ok(n)
  assert.deepEqual(n.rows[0].daily, [])
  assert.deepEqual(n.day.events, [])
  assert.deepEqual(n.warnings, [])
  assert.equal(n.needsReplyCount, 0)
  const full = normalizeDay(JSON.parse(JSON.stringify(MOCK_DAY)))
  assert.equal(full?.needsReplyCount, 2)
})

test('headerRight, footerLeft, and the plan lines drop ".0" from whole hours', () => {
  assert.equal(headerRight({ totals: { target: 28, logged: 4, remaining: 24 } }), 'Week 4 / 28h')
  assert.equal(headerRight({ totals: { target: 28.9, logged: 1.3, remaining: 27.6 } }), 'Week 1.3 / 28.9h')
  const whole = day({ day: { ...MOCK_DAY.day, loggedHours: 1, hoursLeft: 8 } })
  assert.equal(footerLeft(whole), 'Today 1h · 8h to go')
  const lines = planLines(whole)
  assert.equal(lines[0], 'Hours left today: 8h')
  assert.equal(lines[1], 'Today 1/9 ■□□□□□□□')
})

test('detailLines shows whole hours with no ".0" and keeps decimals', () => {
  const r = row({
    label: 'Mixed',
    target: 4,
    logged: 2.5,
    remaining: 1.5,
    daily: [
      { date: '2026-12-21', logged: 2 },
      { date: '2026-12-22', logged: 0.5 },
    ],
  })
  const lines = detailLines(r, {})
  assert.deepEqual(lines.slice(0, 4), ['Mixed', 'Target 4h', 'Logged 2.5h', 'Remaining 1.5h'])
  assert.ok(lines.includes('Mon 21  2h'))
  assert.ok(lines.includes('Tue 22  0.5h'))
  assert.equal(lines.at(-1), 'Total 2.5h')
})

test('detailLines says "Over by" only when the overage is at least 0.05 hours', () => {
  const over = detailLines(row({ target: 4, logged: 5, remaining: -1 }), {})
  assert.ok(over.includes('Over by 1h'))
  const edge = detailLines(row({ target: 4, logged: 4.04, remaining: -0.04 }), {})
  assert.ok(edge.includes('Remaining 0h'))
})
