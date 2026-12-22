// Text cleanup for Slack messages on the glasses. Everything here is pure.
// The glasses draw plain text only, so these functions remove Slack markup,
// emoji, divider lines, and extra blank space. They change what the
// glasses show. They never change the message that the app stores or
// the reply that the app sends.
// The end of the file builds the three Slack text pages that show
// directions: the message, the recording page, and the send confirm page.

import { fitBytes, MAX_ITEM_BYTES } from './day.ts'
import { cutText, directionsFooter, pageWithDirections } from './directions.ts'

// A divider line is only dividing characters, three or more, with optional spaces.
const DIVIDER_LINE = /^(?:[-=_*~#\u2500-\u257F]\s*){3,}$/

// A Slack shortcode such as :wave: or :wave-blob:. The lookarounds keep
// clock times such as 10:30:45 and words such as Note:this:that intact.
const SHORTCODE = /(?<!\w):(?:[a-z][a-z0-9_+'-]*|[+-]1|100)(?::skin-tone-\d)?:(?!\w)/gi

// Real emoji characters, plus the joiners and selectors that build them.
// The copyright, registered, and trademark signs stay, because they are text.
const EMOJI = /(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}|[\u200D\uFE0E\uFE0F\u20E3\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}]/gu

const SHORT_URL_MAX = 40

// "https://www.example.com/a/b?x=1#top" becomes "example.com/a/b".
function shortUrl(url: string): string {
  let text = url.replace(/^[a-z][a-z0-9+.-]*:(?:\/\/)?/i, '')
  text = text.replace(/^www\./i, '').replace(/[?#].*$/, '').replace(/\/+$/, '')
  if (text.length <= SHORT_URL_MAX) return text
  return text.slice(0, SHORT_URL_MAX - 1) + '…'
}

// Turn Slack tokens such as <@U1|sam> and <https://x.com|label> into plain text.
function replaceSlackTokens(text: string): string {
  return text.replace(/<([^<>\n]+)>/g, (whole, inner: string) => {
    const bar = inner.indexOf('|')
    const target = bar === -1 ? inner : inner.slice(0, bar)
    const label = bar === -1 ? '' : inner.slice(bar + 1).trim()
    if (target.startsWith('@')) return label ? `@${label.replace(/^@/, '')}` : ''
    if (target.startsWith('#')) return label ? `#${label.replace(/^#/, '')}` : ''
    if (target.startsWith('!')) {
      const word = target.slice(1)
      if (word === 'channel' || word === 'here' || word === 'everyone') return `@${word}`
      return label
    }
    if (/^(?:https?:|mailto:|tel:)/i.test(target)) return label || shortUrl(target)
    return whole
  })
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

// Remove the *, _, and ~ markers that wrap a word or phrase. A marker
// inside a word stays, so snake_case, 2*3, and a_b_c are not changed.
function stripEmphasis(text: string): string {
  let out = text
  for (let pass = 0; pass < 2; pass += 1) {
    out = out
      .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '$1')
      .replace(/(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/g, '$1')
      .replace(/(?<![\w_])_(?=[^\s_])([^_\n]+?)(?<=[^\s_])_(?![\w_])/g, '$1')
      .replace(/(?<![\w~])~(?=\S)([^~\n]+?)(?<=\S)~(?![\w~])/g, '$1')
  }
  return out
}

function removeDividerLines(lines: string[]): string[] {
  return lines.filter((line) => !DIVIDER_LINE.test(line.trim()))
}

function hasRealWords(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text)
}

// One cleanup pass. Removing emoji or markup can leave new markup behind,
// so tidyText repeats this pass until the text stops changing.
function tidyPass(input: string): string {
  let text = input.replace(SHORTCODE, '').replace(EMOJI, '')
  text = removeDividerLines(text.split('\n'))
    .join('\n')
    .replace(/```/g, '')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/`/g, '')
  text = stripEmphasis(text)
  return removeDividerLines(text.split('\n'))
    .map((line) => line.replace(/[ \t\u00A0]+/g, ' ').trim().replace(/^\*\s+/, '• '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const MAX_TIDY_PASSES = 5

// Clean a message for the detail page. The result keeps its line breaks.
export function tidyText(raw: string): string {
  const original = raw.replace(/\r\n?/g, '\n').trim()
  let text = decodeEntities(replaceSlackTokens(original))
  for (let pass = 0; pass < MAX_TIDY_PASSES; pass += 1) {
    const next = tidyPass(text)
    if (next === text) break
    text = next
  }
  if (text === '' && hasRealWords(original)) return original
  return text
}

const GREETING_START = '(?:[Hh]ey|[Hh]i|[Hh]ello|[Hh]iya|[Hh]owdy|[Yy]o|[Gg]reetings|[Dd]ear|[Gg]ood\\s+(?:[Mm]orning|[Aa]fternoon|[Ee]vening|[Dd]ay)|[Mm]orning|[Aa]fternoon|[Ee]vening)'
// Words that can follow a greeting: a group word, a @mention, or a capitalized name.
const GREETING_NAME = "(?:[Tt]eam|[Aa]ll|[Ee]veryone|[Ee]verybody|[Ff]olks|[Tt]here|[Gg]uys|[Bb]oth|y'all|@\\S+|[A-Z][\\w.'’-]*)"
const GREETING_PREFIX = new RegExp(
  `^${GREETING_START}(?:\\s+${GREETING_NAME}){0,8}?\\s*(?:[,!:]|\\s[-–—])\\s*`,
)
const GREETING_ONLY_MAX_WORDS = 5

// Drop a greeting such as "Hey Team," from the start of a line.
// A line that holds only a greeting comes back empty.
function withoutGreeting(line: string): string {
  const match = GREETING_PREFIX.exec(line)
  if (!match) return line
  const rest = line.slice(match[0].length).trim()
  if (rest !== '') return rest
  const words = line.split(/\s+/).length
  return words <= GREETING_ONLY_MAX_WORDS ? '' : line
}

// Clean a message for the list line. The result is one line.
export function previewText(raw: string): string {
  const lines = tidyText(raw)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
  if (lines.length === 0) return ''
  const first = withoutGreeting(lines[0])
  const kept = first === '' ? lines.slice(1) : [first, ...lines.slice(1)]
  // A message that is only a greeting keeps its greeting.
  const chosen = kept.length > 0 ? kept : lines
  return chosen.join(' ').replace(/\s+/g, ' ').trim()
}

interface SenderFields {
  kind: 'mention' | 'dm' | 'channel'
  channel: string
  author: string
}

// "#credit-karma" for a channel and "DM" for a direct message.
export function channelLabel(msg: Pick<SenderFields, 'kind' | 'channel'>): string {
  if (msg.kind === 'dm') return 'DM'
  return msg.channel.trim() || 'DM'
}

// "Keith Smith" becomes "Keith". A handle such as "logan.house2" becomes "Logan".
export function senderFirstName(author: string): string {
  const name = author.trim()
  if (name.includes(' ')) return name.split(/\s+/)[0]
  const handle = name.split(/[._]/)[0].replace(/\d+$/, '')
  if (handle === name || handle === '') return name
  return handle.charAt(0).toUpperCase() + handle.slice(1)
}

// "#credit-karma · Keith: a few Sprint 50 updates…", cut to the list item limit in bytes.
export function listLine(msg: SenderFields & { text: string }, maxBytes = MAX_ITEM_BYTES): string {
  const preview = previewText(msg.text) || '(no text)'
  return fitBytes(`${channelLabel(msg)} · ${senderFirstName(msg.author)}: ${preview}`, maxBytes)
}

// "#credit-karma · Keith Smith · 2:19 PM", the first line of the detail page.
export function detailHeader(msg: SenderFields & { time: string }): string {
  return [channelLabel(msg), msg.author.trim(), msg.time.trim()].filter((part) => part !== '').join(' · ')
}

// ---- Text pages with directions ----

// The directions of the message page, one for each line.
export const SLACK_DETAIL_DIRECTIONS = ['Press: mark read', 'Double-press: back and clear', 'Menu: voice reply / dismiss']
// The directions of the page that shows while the app records, one for each line.
export const RECORDING_DIRECTIONS = ['Press: stop and transcribe', 'Double-press: cancel']
// The directions of the page that asks to send a Slack reply, one for each line.
export const SLACK_CONFIRM_DIRECTIONS = ['Press: send', 'Double-press: cancel']

// The message page. The lines are:
//   the note, then a blank line (only when there is a note)
//   "#credit-karma · Keith Smith · 2:19 PM"
//   (blank)
//   the tidy message
//   (blank)
//   a rule line of hyphens
//   Press: mark read
//   Double-press: back and clear
//   Menu: voice reply / dismiss
// The page never passes maxChars. Only the message is cut, and a cut
// message ends with "…". The rule and the directions always stay whole.
export function slackDetailText(
  msg: SenderFields & { time: string; text: string },
  note: string,
  maxChars: number,
): string {
  const top = `${note ? `${note}\n\n` : ''}${detailHeader(msg)}\n\n`
  const footer = directionsFooter(SLACK_DETAIL_DIRECTIONS)
  return `${top}${cutText(tidyText(msg.text) || '(no text)', maxChars - top.length - footer.length)}${footer}`
}

// The page that shows while the app records.
export function recordingText(maxChars: number): string {
  return pageWithDirections('● Recording… speak now.', RECORDING_DIRECTIONS, maxChars)
}

// The page that asks to send a Slack reply. The page never passes
// maxChars. Only the transcript is cut. The caller sends the whole
// transcript, not the cut one.
export function slackConfirmText(transcript: string, maxChars: number): string {
  const top = 'Send this reply?\n\n“'
  const end = '”'
  const footer = directionsFooter(SLACK_CONFIRM_DIRECTIONS)
  const flat = transcript.replace(/\s+/g, ' ').trim()
  return `${top}${cutText(flat, maxChars - top.length - end.length - footer.length)}${end}${footer}`
}
