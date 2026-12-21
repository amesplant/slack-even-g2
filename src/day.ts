// "My day" data types and pure text helpers.
//
// This file has no SDK, DOM, or network code. main.ts calls these
// helpers to build the strings it puts on the glasses. The check script
// scripts/day-format.check.ts tests them with plain Node.
//
// Use only syntax that Node can strip from TypeScript (no enums, no
// parameter properties). The check script imports this file directly.

export type RowGroup = 'project' | 'overhead' | 'investment'

export interface DayRowDaily {
  date: string // YYYY-MM-DD
  logged: number | null
  // Optional. The server may mark a leave day here instead of in
  // DayResponse.leaveDates. The helpers accept either place.
  leave?: boolean
}

export interface DayRow {
  id: string
  label: string
  group: RowGroup
  target: number | null
  kind: 'allocated' | 'planned'
  logged: number | null
  remaining: number | null
  loggedToday: number | null
  daily: DayRowDaily[]
}

export type Rsvp = 'accepted' | 'needsAction' | 'tentative'

export interface DayEvent {
  date: string
  start: string // "09:30" or an ISO date-time
  end: string
  title: string
  category: string
  // The answer given to the invite. An older server may omit it.
  rsvp?: Rsvp
}

// An upcoming meeting that has no answer yet.
export interface NeedsReplyItem {
  date: string
  start: string
  end: string
  title: string
}

export interface DayResponse {
  weekStart: string
  timeZone: string
  today: string // YYYY-MM-DD in timeZone
  snapshotAt: string | null
  hoursAt: string | null
  stale: boolean
  rows: DayRow[]
  totals: { target: number | null; logged: number | null; remaining: number | null }
  day: {
    date: string
    working: boolean
    loggedHours: number | null
    hoursLeft: number | null
    events: DayEvent[]
  }
  warnings: string[]
  // Optional. Dates (YYYY-MM-DD) of leave days in the week.
  leaveDates?: string[]
  // Upcoming meetings with no answer, at most 10, sorted by time. An
  // older server omits both fields. Treat that as zero.
  needsReply?: NeedsReplyItem[]
  needsReplyCount?: number
}

// Firmware limits for one native list item. The item name is measured
// in UTF-8 bytes, so a glyph such as ░ counts as three bytes.
export const MAX_ITEM_BYTES = 63

// Progress bar look. Change BAR_STYLE to switch styles. It takes any name
// in BAR_STYLES below.
//   'solid-outline': ■■■□□□□□  the default, 8 cells wide
//   'ascii': [###.......]  safe in any font, 10 cells wide
// The user picked 'solid-outline' on their glasses on 2026-12-21, so the
// font has both glyphs. The glasses firmware drops any glyph that its
// font lacks. If a different font shows gaps or blanks in the bar, set
// BAR_STYLE to 'ascii'. That style stays as the fallback.
export type BarStyle =
  | 'ascii'
  | 'block'
  | 'solid-outline'
  | 'parallelogram'
  | 'tall'
  | 'block-shade'
  | 'dark-shade'
  | 'block-outline'

export const BAR_STYLE: BarStyle = 'solid-outline'

// One bar style. A bar is `cells` cells wide. Filled cells use `filled`
// and the rest use `empty`. A framed bar adds "[" and "]" around the cells.
export interface BarGlyphs {
  filled: string
  empty: string
  cells: number
  framed: boolean
}

// Each block glyph is 3 bytes, so 8 cells take 24 bytes. That leaves room
// for the label inside the 63 bytes of a list item.
export const BAR_STYLES: Record<BarStyle, BarGlyphs> = {
  ascii: { filled: '#', empty: '.', cells: 10, framed: true },
  block: { filled: '█', empty: '░', cells: 8, framed: false },
  'solid-outline': { filled: '■', empty: '□', cells: 8, framed: false },
  parallelogram: { filled: '▰', empty: '▱', cells: 8, framed: false },
  tall: { filled: '▮', empty: '▯', cells: 8, framed: false },
  'block-shade': { filled: '█', empty: '▒', cells: 8, framed: false },
  'dark-shade': { filled: '▓', empty: '░', cells: 8, framed: false },
  'block-outline': { filled: '█', empty: '□', cells: 8, framed: false },
}

export function barCells(style: BarStyle): number {
  return BAR_STYLES[style].cells
}

// Checks that a server or cache value has the shape the helpers need.
// Missing lists become empty lists. Returns null for anything else.
export function normalizeDay(raw: unknown): DayResponse | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Partial<DayResponse>
  if (!Array.isArray(r.rows) || typeof r.day !== 'object' || r.day === null) return null
  const totals = r.totals ?? { target: null, logged: null, remaining: null }
  return {
    weekStart: r.weekStart ?? '',
    timeZone: r.timeZone ?? 'UTC',
    today: r.today ?? r.day.date ?? '',
    snapshotAt: r.snapshotAt ?? null,
    hoursAt: r.hoursAt ?? null,
    stale: r.stale === true,
    rows: r.rows.map((row) => ({ ...row, daily: Array.isArray(row.daily) ? row.daily : [] })),
    totals,
    day: { ...r.day, events: Array.isArray(r.day.events) ? r.day.events : [] },
    warnings: Array.isArray(r.warnings) ? r.warnings.filter((w) => typeof w === 'string') : [],
    leaveDates: Array.isArray(r.leaveDates) ? r.leaveDates : undefined,
    needsReply: Array.isArray(r.needsReply) ? r.needsReply : [],
    needsReplyCount:
      typeof r.needsReplyCount === 'number'
        ? r.needsReplyCount
        : Array.isArray(r.needsReply)
          ? r.needsReply.length
          : 0,
  }
}

const encoder = new TextEncoder()

export function byteLength(text: string): number {
  return encoder.encode(text).length
}

// Cut text to at most maxBytes UTF-8 bytes. The cut never splits a
// character. When the text is cut, the last character is "…".
export function fitBytes(text: string, maxBytes: number): string {
  if (byteLength(text) <= maxBytes) return text
  const ellipsis = '…'
  const budget = maxBytes - byteLength(ellipsis)
  if (budget <= 0) return ''
  let out = ''
  let used = 0
  for (const ch of text) {
    const size = byteLength(ch)
    if (used + size > budget) break
    out += ch
    used += size
  }
  return out.trimEnd() + ellipsis
}

// Hours with at most one decimal. Half rounds up. A whole number has no
// ".0", so 16 is "16" and 7.4 stays "7.4". A small negative value that
// rounds to zero is "0", never "-0". A null value is "--".
export function fmtHours(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--'
  const tenths = Math.round(value * 10 + (value < 0 ? -1e-9 : 1e-9))
  const rounded = tenths / 10
  return (rounded === 0 ? 0 : rounded).toFixed(1).replace(/\.0$/, '')
}

export function progressBar(
  logged: number | null,
  target: number | null,
  style: BarStyle = BAR_STYLE,
  cells: number = barCells(style),
): string {
  const ratio =
    logged !== null && target !== null && target > 0 ? Math.min(Math.max(logged / target, 0), 1) : 0
  let filled = Math.round(ratio * cells)
  // Any logged time shows at least one cell.
  if (filled === 0 && logged !== null && logged > 0 && target !== null && target > 0) filled = 1
  const empty = cells - filled
  const glyphs = BAR_STYLES[style]
  const body = glyphs.filled.repeat(filled) + glyphs.empty.repeat(empty)
  return glyphs.framed ? `[${body}]` : body
}

// Hours left on a row. The server value wins. Without it, target minus logged.
function remainingOf(row: DayRow): number | null {
  if (row.remaining !== null) return row.remaining
  if (row.target !== null && row.logged !== null) return row.target - row.logged
  return null
}

function hoursLeftText(row: DayRow): string {
  const remaining = remainingOf(row)
  if (remaining === null) return ''
  if (remaining < 0 && fmtHours(-remaining) !== '0') return `${fmtHours(-remaining)} over`
  return `${fmtHours(remaining)} left`
}

// A row with no target and no logged hours is noise, so the dashboard
// hides it. A row with logged hours above 0 stays. The server totals
// do not change, because a hidden row adds 0 hours.
export function isRowVisible(row: Pick<DayRow, 'target' | 'logged'>): boolean {
  return (row.target ?? 0) > 0 || (row.logged ?? 0) > 0
}

export function visibleRows(data: Pick<DayResponse, 'rows'>): DayRow[] {
  return data.rows.filter(isRowVisible)
}

// The shortest label rowLine keeps, in bytes. Eight bytes are five
// ASCII letters and the "…" mark, so the label shows six characters.
const MIN_LABEL_BYTES = 8

// One list item, for example "BAMPFA 0/16 □□□□□□□□ 16 left".
// The line never passes maxBytes. When the line is too long, the label
// shrinks first, down to MIN_LABEL_BYTES. If the label would shrink
// further, rowLine drops the "left" or "over" text and gives that room
// to the label. If the label still does not fit, rowLine cuts the whole line.
export function rowLine(
  row: DayRow,
  style: BarStyle = BAR_STYLE,
  maxBytes: number = MAX_ITEM_BYTES,
): string {
  const core = [`${fmtHours(row.logged)}/${fmtHours(row.target)}`, progressBar(row.logged, row.target, style)]
  const left = hoursLeftText(row)
  const tailParts = left ? [...core, left] : core
  const label = row.label.replace(/\s+/g, ' ').trim()
  const plain = `${label} ${tailParts.join(' ')}`
  // The word "planned" goes on only when the whole line still fits.
  const withPlanned = `${plain} planned`
  if (row.kind === 'planned' && byteLength(withPlanned) <= maxBytes) return withPlanned
  if (byteLength(plain) <= maxBytes) return plain
  const tail = ' ' + tailParts.join(' ')
  const labelBudget = maxBytes - byteLength(tail)
  if (labelBudget >= MIN_LABEL_BYTES) return fitBytes(label, labelBudget) + tail
  // Drop the "left" or "over" text.
  const shortTail = ' ' + core.join(' ')
  const shortBudget = maxBytes - byteLength(shortTail)
  if (shortBudget >= MIN_LABEL_BYTES) return fitBytes(label, shortBudget) + shortTail
  return fitBytes(`${label}${shortTail}`, maxBytes)
}

// Reads YYYY-MM-DD as a calendar date. The day of the week does not
// depend on any time zone, so the date is read as UTC.
function parseDate(date: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date)
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12))
  return Number.isNaN(d.getTime()) ? null : d
}

function dateParts(date: Date, timeZone: string, opts: Intl.DateTimeFormatOptions): Record<string, string> {
  const parts: Record<string, string> = {}
  for (const p of new Intl.DateTimeFormat('en-US', { ...opts, timeZone }).formatToParts(date)) {
    parts[p.type] = p.value
  }
  return parts
}

// How many meetings wait for an answer.
export function needsReplyCountOf(data: Pick<DayResponse, 'needsReply' | 'needsReplyCount'>): number {
  const n = data.needsReplyCount ?? data.needsReply?.length ?? 0
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

// "2 to reply", or null when no meeting waits for an answer.
export function replyNotice(data: Pick<DayResponse, 'needsReply' | 'needsReplyCount'>): string | null {
  const n = needsReplyCountOf(data)
  return n > 0 ? `${n} to reply` : null
}

// The widest left header text, in characters. The left header container
// is 288 px wide. The text "MON 21 DEC · 2 meetings" has 23 characters
// and fits on one line. This limit adds a little room above it. The
// glasses font has no fixed width, so check the limit on the glasses.
export const HEADER_LEFT_MAX_CHARS = 26

// "MON 21 DEC". Uses data.today. Falls back to the current time in
// the snapshot's time zone if that date is missing or invalid.
// A count above 0 adds a part: " · 2 meetings" for meetings that wait
// for an answer, and " · 3 Teamwork" for Teamwork requests. Both parts
// together are too wide, so they change to the short forms "2 mtg" and
// "3 TW". If the text is still wider than HEADER_LEFT_MAX_CHARS, the
// spaces around the dots go. The last step cuts the text.
export function headerLeft(
  data: Pick<DayResponse, 'today' | 'timeZone' | 'needsReply' | 'needsReplyCount'>,
  now: Date = new Date(),
  requestCount = 0,
): string {
  const calendar = parseDate(data.today)
  const date = calendar ?? now
  const zone = calendar ? 'UTC' : data.timeZone || 'UTC'
  const p = dateParts(date, zone, { weekday: 'short', day: 'numeric', month: 'short' })
  const text = `${p.weekday} ${p.day} ${p.month}`.toUpperCase()
  const meetings = needsReplyCountOf(data)
  const teamwork = Number.isFinite(requestCount) && requestCount > 0 ? Math.floor(requestCount) : 0
  if (meetings === 0 && teamwork === 0) return text
  const long: string[] = []
  const short: string[] = []
  if (meetings > 0) {
    long.push(`${meetings} ${meetings === 1 ? 'meeting' : 'meetings'}`)
    short.push(`${meetings} mtg`)
  }
  if (teamwork > 0) {
    long.push(`${teamwork} Teamwork`)
    short.push(`${teamwork} TW`)
  }
  const candidates = [
    [text, ...long].join(' · '),
    [text, ...short].join(' · '),
    [text, ...short].join('·'),
  ]
  const fit = candidates.find((c) => c.length <= HEADER_LEFT_MAX_CHARS)
  return fit ?? candidates[2].slice(0, HEADER_LEFT_MAX_CHARS - 1) + '…'
}

// "Week 1.3 / 31.9h"
export function headerRight(data: Pick<DayResponse, 'totals'>): string {
  return `Week ${fmtHours(data.totals.logged)} / ${fmtHours(data.totals.target)}h`
}

// "6:47a" or "1:05p", in the given time zone.
export function clockShort(iso: string | null, timeZone: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const p = dateParts(d, timeZone || 'UTC', { hour: 'numeric', minute: '2-digit', hour12: true })
  const suffix = p.dayPeriod?.toUpperCase().startsWith('P') ? 'p' : 'a'
  return `${p.hour}:${p.minute}${suffix}`
}

// True when a warning says that the hours are out of date.
export function isOlderHoursWarning(warning: string): boolean {
  return /\b(older|stale|outdated|out of date)\b/i.test(warning)
}

// 'loading' means the app shows cached numbers while a fetch runs.
export type Freshness = 'fresh' | 'loading' | 'offline' | 'notConfigured'

export interface FooterOptions {
  freshness?: Freshness
  // True when the footer has no third line for the first warning.
  // The footer then ends with "!" instead.
  bangForWarning?: boolean
}

// "Today 1.3h · 7.7h to go"
export function footerLeft(data: Pick<DayResponse, 'day' | 'warnings'>, opts: FooterOptions = {}): string {
  const { day } = data
  let text = day.working
    ? `Today ${fmtHours(day.loggedHours)}h · ${fmtHours(day.hoursLeft)}h to go`
    : 'Today off'
  if (opts.bangForWarning && data.warnings.length > 0) text += ' !'
  return text
}

// "Updated 6:47a", with " (old)" when the hours may be out of date.
export function footerRight(
  data: Pick<DayResponse, 'hoursAt' | 'stale' | 'timeZone' | 'warnings'>,
  opts: FooterOptions = {},
): string {
  if (opts.freshness === 'offline') return 'Offline'
  if (opts.freshness === 'notConfigured') return 'Not set up'
  const time = clockShort(data.hoursAt, data.timeZone)
  if (opts.freshness === 'loading') return time ? `Updating… ${time}` : 'Updating…'
  let text = time ? `Updated ${time}` : 'Updated --'
  if (data.stale || data.warnings.some(isOlderHoursWarning)) text += ' (old)'
  return text
}

// The first warning, cut to fit one small line.
export function warningLine(data: Pick<DayResponse, 'warnings'>, maxChars = 64): string | null {
  const first = data.warnings[0]
  if (!first) return null
  const flat = first.replace(/\s+/g, ' ').trim()
  return flat.length <= maxChars ? flat : flat.slice(0, maxChars - 1).trimEnd() + '…'
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// "Mon 21"
export function dayLabel(date: string): string {
  const d = parseDate(date)
  if (!d) return date
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}`
}

export function isLeaveDay(
  data: Pick<DayResponse, 'leaveDates'>,
  entry: Pick<DayRowDaily, 'date' | 'leave'>,
): boolean {
  return entry.leave === true || (data.leaveDates ?? []).includes(entry.date.slice(0, 10))
}

// True for Saturday and Sunday. Reads the date as a calendar date.
function isWeekend(date: string): boolean {
  const d = parseDate(date)
  return d !== null && (d.getUTCDay() === 0 || d.getUTCDay() === 6)
}

// The text page for one project. It lists Monday to Friday always. It
// lists Saturday and Sunday only when that day has logged hours above 0.
// Leave days show "leave". Then comes the total. The page has no blank
// lines because a full screen holds only about ten.
export function detailLines(row: DayRow, data: Pick<DayResponse, 'leaveDates'>): string[] {
  const lines = [row.label, `Target ${fmtHours(row.target)}h`, `Logged ${fmtHours(row.logged)}h`]
  const remaining = remainingOf(row)
  lines.push(
    remaining === null
      ? 'Remaining --'
      : remaining < 0 && fmtHours(-remaining) !== '0'
        ? `Over by ${fmtHours(-remaining)}h`
        : `Remaining ${fmtHours(remaining)}h`,
  )
  for (const entry of row.daily) {
    if (isWeekend(entry.date) && !(entry.logged !== null && entry.logged > 0)) continue
    const value = isLeaveDay(data, entry) ? 'leave' : `${fmtHours(entry.logged)}h`
    lines.push(`${dayLabel(entry.date)}  ${value}`)
  }
  lines.push(`Total ${fmtHours(row.logged)}h`)
  return lines
}

// "09:30" from "09:30" or from an ISO date-time. Other text stays as it is.
export function eventTime(value: string, timeZone: string): string {
  if (/^\d{1,2}:\d{2}$/.test(value)) return value.padStart(5, '0')
  const d = new Date(value)
  if (/T/.test(value) && !Number.isNaN(d.getTime())) {
    const p = dateParts(d, timeZone || 'UTC', { hour: '2-digit', minute: '2-digit', hour12: false })
    return `${p.hour === '24' ? '00' : p.hour}:${p.minute}`
  }
  return value
}

// "?" for an invite with no answer, "~" for a maybe, otherwise nothing.
export function rsvpMark(rsvp: Rsvp | undefined): string {
  return rsvp === 'needsAction' ? '?' : rsvp === 'tentative' ? '~' : ''
}

// The bar line for the plan page, for example "Today 1.3/9 ■□□□□□□□".
// The server sends no field for the hours planned today. So the planned
// hours are loggedHours plus hoursLeft. The line is null when either
// value is missing or the planned hours are 0 or less.
export function todayBarLine(
  day: Pick<DayResponse['day'], 'working' | 'loggedHours' | 'hoursLeft'>,
  style: BarStyle = BAR_STYLE,
): string | null {
  if (!day.working || day.loggedHours === null || day.hoursLeft === null) return null
  const planned = day.loggedHours + day.hoursLeft
  if (!Number.isFinite(planned) || planned <= 0) return null
  return `Today ${fmtHours(day.loggedHours)}/${fmtHours(planned)} ${progressBar(day.loggedHours, planned, style)}`
}

// The text page for today. The first line is the hours left, and the
// bar line follows it on a working day. Lines stop at maxChars, and a
// last line tells how many events did not fit.
export function planLines(
  data: Pick<DayResponse, 'day' | 'timeZone'>,
  maxChars = 900,
): string[] {
  const { day, timeZone } = data
  const lines: string[] = []
  lines.push(day.working ? `Hours left today: ${fmtHours(day.hoursLeft)}h` : 'Today off')
  const bar = todayBarLine(day)
  if (bar) lines.push(bar)
  lines.push('')
  const events = day.events
    .filter((e) => !e.date || !day.date || e.date.slice(0, 10) === day.date.slice(0, 10))
    .map((e) => ({
      time: eventTime(e.start, timeZone),
      mark: rsvpMark(e.rsvp),
      title: e.title.replace(/\s+/g, ' ').trim(),
    }))
    .sort((a, b) => a.time.localeCompare(b.time))
  if (events.length === 0) {
    lines.push('No events today.')
    return lines
  }
  let used = lines.join('\n').length
  let shown = 0
  for (const e of events) {
    const line = `${e.mark ? e.mark + ' ' : ''}${e.time} ${e.title}`
    // Keep room for the "+N more" line.
    if (used + line.length + 1 > maxChars - 12) break
    lines.push(line)
    used += line.length + 1
    shown += 1
  }
  if (shown < events.length) lines.push(`+${events.length - shown} more`)
  return lines
}

// The text page for meetings with no answer. Each line is
// "Tue 22 13:00 Title". The last line says where to reply.
export function needsReplyLines(
  data: Pick<DayResponse, 'needsReply' | 'needsReplyCount' | 'timeZone'>,
  maxChars = 900,
): string[] {
  const note = 'Reply in Google Calendar'
  const items = [...(data.needsReply ?? [])]
    .map((m) => ({
      sort: `${m.date.slice(0, 10)} ${eventTime(m.start, data.timeZone)}`,
      line: `${dayLabel(m.date)} ${eventTime(m.start, data.timeZone)} ${m.title.replace(/\s+/g, ' ').trim()}`,
    }))
    .sort((a, b) => a.sort.localeCompare(b.sort))
  const total = Math.max(needsReplyCountOf(data), items.length)
  const lines: string[] = [total > 0 ? `Meetings to reply to (${total})` : 'No meetings to reply to', '']
  let used = lines.join('\n').length + note.length + 2
  let shown = 0
  for (const item of items) {
    // Keep room for the "+N more" line.
    if (used + item.line.length + 1 > maxChars - 12) break
    lines.push(item.line)
    used += item.line.length + 1
    shown += 1
  }
  if (shown < total) lines.push(`+${total - shown} more`)
  lines.push('', note)
  return lines
}
