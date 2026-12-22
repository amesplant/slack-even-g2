// Teamwork requests: data types and pure text helpers.
//
// A request is a Teamwork comment that needs your answer. The server
// finds them. This file has no SDK, DOM, or network code. main.ts calls
// these helpers to build the strings it puts on the glasses. The check
// script scripts/requests.check.ts tests them with plain Node.
//
// Use only syntax that Node can strip from TypeScript (no enums, no
// parameter properties). The imports from day.ts name the .ts file, so
// that Node can load this file directly.

import { byteLength, fitBytes, MAX_ITEM_BYTES } from './day.ts'
import { directionsFooter, directionsLines } from './directions.ts'

export interface TeamworkRequest {
  id: string
  taskId: string
  project: string
  task: string
  from: string
  at: string // ISO date-time of the comment
  ageDays: number // whole days since the comment
  text: string // plain text, at most MAX_TEXT_CHARS characters
  url: string
}

// The 200 answer of GET /api/teamwork/requests.
export interface RequestsResponse {
  ok: true
  fetchedAt: string
  windowDays: number
  // The total number of requests. It can be larger than items.length.
  count: number
  // Oldest first, at most MAX_REQUEST_ITEMS.
  items: TeamworkRequest[]
  warnings: string[]
}

export const MAX_REQUEST_ITEMS = 15
export const MAX_TEXT_CHARS = 700

// Checks that a server or cache value has the shape the helpers need.
// Missing lists become empty lists. Returns null for anything else,
// including an error answer ({ ok: false }).
export function normalizeRequests(raw: unknown): RequestsResponse | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  if (r.ok !== true) return null
  if (r.items !== undefined && !Array.isArray(r.items)) return null
  if (r.warnings !== undefined && !Array.isArray(r.warnings)) return null
  const items: TeamworkRequest[] = []
  for (const entry of (r.items as unknown[] | undefined) ?? []) {
    if (typeof entry !== 'object' || entry === null) continue
    const e = entry as Record<string, unknown>
    if (typeof e.id !== 'string' || e.id === '') continue
    const text = typeof e.text === 'string' ? e.text : ''
    const ageDays = typeof e.ageDays === 'number' && Number.isFinite(e.ageDays) ? e.ageDays : 0
    items.push({
      id: e.id,
      taskId: typeof e.taskId === 'string' ? e.taskId : '',
      project: typeof e.project === 'string' ? e.project : '',
      task: typeof e.task === 'string' ? e.task : '',
      from: typeof e.from === 'string' ? e.from : '',
      at: typeof e.at === 'string' ? e.at : '',
      ageDays: Math.max(0, Math.floor(ageDays)),
      text: clampText(text, MAX_TEXT_CHARS),
      url: typeof e.url === 'string' ? e.url : '',
    })
    if (items.length === MAX_REQUEST_ITEMS) break
  }
  const count = typeof r.count === 'number' && Number.isFinite(r.count) ? Math.floor(r.count) : 0
  return {
    ok: true,
    fetchedAt: typeof r.fetchedAt === 'string' ? r.fetchedAt : '',
    windowDays: typeof r.windowDays === 'number' && Number.isFinite(r.windowDays) ? r.windowDays : 7,
    count: Math.max(count, items.length),
    items,
    warnings: ((r.warnings as unknown[] | undefined) ?? []).filter((w): w is string => typeof w === 'string'),
  }
}

// Cuts text to at most max characters. A cut text ends with "…".
function clampText(text: string, max: number): string {
  const chars = Array.from(text)
  if (chars.length <= max) return text
  return chars.slice(0, max - 1).join('').trimEnd() + '…'
}

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

// "today" for 0 days, otherwise "5d".
export function ageLabel(ageDays: number): string {
  const n = Number.isFinite(ageDays) ? Math.max(0, Math.floor(ageDays)) : 0
  return n === 0 ? 'today' : `${n}d`
}

// The shortest title that requestLine keeps, in bytes. Ten bytes are
// about seven ASCII letters and the "…" mark.
const MIN_TITLE_BYTES = 10
// The shortest project name that requestLine keeps, in bytes.
const MIN_PROJECT_BYTES = 6

// One list item, for example "BAMPFA: Footer links on mobile · Marta · 3d".
// The line never passes maxBytes. When the line is too long, the title
// shrinks first, down to MIN_TITLE_BYTES. Then the project name shrinks,
// down to MIN_PROJECT_BYTES. If the line is still too long, requestLine
// cuts the whole line.
export function requestLine(
  item: Pick<TeamworkRequest, 'project' | 'task' | 'from' | 'ageDays'>,
  maxBytes: number = MAX_ITEM_BYTES,
): string {
  const project = flat(item.project)
  const task = flat(item.task)
  const tail = ` · ${[flat(item.from), ageLabel(item.ageDays)].filter(Boolean).join(' · ')}`
  const head = (p: string) => (p ? `${p}: ` : '')
  const full = `${head(project)}${task}${tail}`
  if (byteLength(full) <= maxBytes) return full
  const titleBudget = maxBytes - byteLength(head(project)) - byteLength(tail)
  if (titleBudget >= MIN_TITLE_BYTES) return `${head(project)}${fitBytes(task, titleBudget)}${tail}`
  const projectBudget = maxBytes - byteLength(': ') - byteLength(tail) - MIN_TITLE_BYTES
  if (projectBudget >= MIN_PROJECT_BYTES) {
    const shortProject = fitBytes(project, projectBudget)
    const room = maxBytes - byteLength(head(shortProject)) - byteLength(tail)
    return `${head(shortProject)}${fitBytes(task, room)}${tail}`
  }
  return fitBytes(`${head(project)}${task}${tail}`, maxBytes)
}

// The title line of the list page. "TEAMWORK · 3 to answer". When the
// server counts more requests than it sent, the line adds "(showing 15)".
export function requestsTitle(data: Pick<RequestsResponse, 'count' | 'items'>): string {
  const shown = data.items.length
  const total = Math.max(data.count, shown)
  return total > shown ? `TEAMWORK · ${total} to answer (showing ${shown})` : `TEAMWORK · ${total} to answer`
}

// The list items. An empty list has one line that says so.
export function requestListLines(data: Pick<RequestsResponse, 'items'>): string[] {
  return data.items.length > 0 ? data.items.slice(0, MAX_REQUEST_ITEMS).map((i) => requestLine(i)) : ['Nothing waiting on you.']
}

// The flyout item name. The count shows once it is known.
export function requestsMenuName(count: number | null | undefined): string {
  return typeof count === 'number' && Number.isFinite(count) && count >= 0
    ? `Requests · Teamwork (${Math.floor(count)})`
    : 'Requests · Teamwork'
}

// "Dec 16" for an ISO date-time, in the given time zone. An invalid
// date gives null.
function shortDate(iso: string, timeZone: string): string | null {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return null
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: timeZone || 'UTC' }).format(d)
  } catch {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(d)
  }
}

// Breaks text into lines of at most width characters. A line break in
// the text stays. A run of blank lines becomes one blank line. A word
// longer than the width is cut at the width.
export function wrapText(text: string, width = 40): string[] {
  const out: string[] = []
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('')
      continue
    }
    let line = ''
    for (let word of words) {
      while (word.length > width) {
        if (line) {
          out.push(line)
          line = ''
        }
        out.push(word.slice(0, width))
        word = word.slice(width)
      }
      if (!line) line = word
      else if (line.length + 1 + word.length <= width) line += ` ${word}`
      else {
        out.push(line)
        line = word
      }
    }
    if (line) out.push(line)
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  return out
}

function clipLine(text: string, max: number): string {
  const chars = Array.from(flat(text))
  return chars.length <= max ? chars.join('') : chars.slice(0, max - 1).join('').trimEnd() + '…'
}

// The directions of the request detail page, one for each line.
export const DETAIL_DIRECTIONS = ['Press: refresh', 'Tap, hold: menu', 'Double-press: back']

// The head lines of the request detail page stay within this many characters,
// so that each one takes one line on the glasses.
const DETAIL_HEAD_CHARS = 40
const DETAIL_PROJECT_CHARS = 18

// The text page for one request. The lines are:
//   Project · <task title>
//   Name · Dec 16
//   the comment, wrapped at about 40 characters
//   a rule line of hyphens
//   Press: refresh
//   Tap, hold: menu
//   Double-press: back
// The head is two lines and the footer is four, so a screen of about nine
// lines keeps three for the comment. The page shows no update time.
// The whole page, with a newline between lines, never passes maxChars.
// Only the comment is cut. A comment that does not fit ends with "…".
// The rule and the directions always stay whole.
export function requestDetailLines(
  item: Pick<TeamworkRequest, 'project' | 'task' | 'from' | 'at' | 'text'>,
  maxChars = 900,
  timeZone = 'UTC',
): string[] {
  const project = clipLine(item.project, DETAIL_PROJECT_CHARS)
  const first = clipLine([project, flat(item.task)].filter(Boolean).join(' · '), DETAIL_HEAD_CHARS)
  const second = clipLine([flat(item.from), shortDate(item.at, timeZone) ?? ''].filter(Boolean).join(' · '), DETAIL_HEAD_CHARS)
  const head = [first, second].filter((line) => line !== '')
  const footer = directionsLines(DETAIL_DIRECTIONS)
  // Room for the comment: the page, minus the head, the footer, and their newlines.
  const fixed = (head.length > 0 ? head.join('\n').length + 1 : 0) + footer.join('\n').length + 1
  const room = maxChars - fixed
  const wrapped = wrapText(item.text.trim()).join('\n')
  let body = wrapped === '' ? '(no text)' : wrapped
  if (body.length > room) {
    if (room <= 1) body = room === 1 ? '…' : ''
    else {
      let cut = body.slice(0, room - 1)
      // Back up to the end of a word when the cut falls inside one.
      const lastBreak = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'))
      if (lastBreak >= cut.length - 12 && /\S/.test(body[room - 1] ?? '')) cut = cut.slice(0, lastBreak)
      body = cut.trimEnd() + '…'
    }
  }
  return [...head, ...(body === '' ? [] : body.split('\n')), ...footer]
}

// ---- Reply by voice ----

// The menu of the request detail page, in this order. The firmware
// allows 63 bytes for one item name.
export const REQUEST_MENU_NAMES = ['Reply by voice', 'Back to list'] as const

// The server accepts a reply of 1 to 2000 characters.
export const REPLY_MAX_CHARS = 2000
// The confirm page never passes this many characters.
export const CONFIRM_MAX_CHARS = 900
// The glasses can show only part of a long text. The confirm page cuts a
// transcript after this many characters. The app still sends the whole text.
export const CONFIRM_SHOW_CHARS = 600
// The directions of the confirm page, one for each line.
export const CONFIRM_DIRECTIONS = ['Press: post', 'Double-press: cancel']
const CONFIRM_TITLE_CHARS = 30
const CONFIRM_NAME_CHARS = 20

// The first word of the sender name. "Haley Ross" gives "Haley".
function firstName(from: string): string {
  const first = flat(from).split(' ')[0] ?? ''
  return first === '' ? 'the sender' : clipLine(first, CONFIRM_NAME_CHARS)
}

function moreLabel(n: number): string {
  return `${n} more ${n === 1 ? 'character' : 'characters'}`
}

// The text of the confirm page for a Teamwork reply. The lines are:
//   Reply to Haley on "Table scroll on phones":
//   (blank)
//   the transcript
//   a rule line of hyphens
//   Press: post
//   Double-press: cancel
// The page never passes maxChars. The rule and the directions always
// stay whole. A transcript over CONFIRM_SHOW_CHARS characters is cut
// there and ends with "… (N more characters)". N is the number of
// characters that the page leaves out. The cut changes only the page.
// The caller sends the whole transcript to the server.
export function teamworkConfirmText(
  item: Pick<TeamworkRequest, 'task' | 'from'>,
  transcript: string,
  maxChars: number = CONFIRM_MAX_CHARS,
): string {
  const head = `Reply to ${firstName(item.from)} on "${clipLine(item.task, CONFIRM_TITLE_CHARS)}":`
  const chars = Array.from(flat(transcript))
  const build = (limit: number): string => {
    const body =
      chars.length <= limit
        ? chars.join('')
        : `${chars.slice(0, limit).join('').trimEnd()}… (${moreLabel(chars.length - limit)})`
    return `${head}\n\n${body}${directionsFooter(CONFIRM_DIRECTIONS)}`
  }
  let limit = CONFIRM_SHOW_CHARS
  let page = build(limit)
  // A character outside the basic plane counts twice in a JavaScript
  // string. The loop makes the cut shorter until the page fits.
  while (page.length > maxChars && limit > 0) {
    limit = Math.max(0, limit - Math.max(1, page.length - maxChars))
    page = build(limit)
  }
  return page
}

// The plain message for a failed reply. The status is the HTTP status of
// the server answer. Status 0 means that the server did not answer.
export function replyErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return 'Reply not accepted: empty or over 2000 characters'
    case 401:
      return 'Reply key is wrong. Enter it again on the phone'
    case 403:
      return 'Not a current request any more'
    case 409:
      return 'Already sent'
    case 429:
      return 'Too many replies this hour, wait'
    case 502:
      return 'Teamwork failed'
    case 503:
    case 404:
      return 'Voice not set up'
    case 0:
      return 'Server unreachable or too slow. Check Teamwork before you try again'
    default:
      return `Reply failed: server answered ${status}`
  }
}

// After these answers the request list is out of date, so the app loads it again.
export function replyNeedsRefresh(status: number): boolean {
  return status === 403 || status === 409
}

// The answer without the request that got a reply. The count goes down by
// one. It never goes below the number of items that are left. When the id
// is not in the list, the same object comes back.
export function removeRequest(data: RequestsResponse, id: string): RequestsResponse {
  const items = data.items.filter((i) => i.id !== id)
  if (items.length === data.items.length) return data
  return { ...data, items, count: Math.max(items.length, data.count - 1) }
}
