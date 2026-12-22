// Fueled Day for Even Realities G2 (Even Hub): hours, plan, and Slack inbox.
//
// The phone WebView page (index.html) handles reply-key entry and
// typed replies; the glasses render native containers on the
// 576x288 monochrome canvas:
//   - List page: header text + native list (swipe = move focus,
//     press = open, double-press = exit dialog on root page)
//   - Detail page: full text container (firmware scrolls overflow),
//     press = mark read + back, double-press = back, contextual
//     NOTE: a press on the detail text container arrives as a
//     textEvent, NOT sysEvent (double/long-press are sysEvents).
//     Handling only sysEvent made ring/temple single-press a no-op
//     on hardware (2026-12-21) while double-press/menu worked.
//     menu (tap then long-press) = Dismiss / Mark read / Reply by voice /
//     Refresh / Back (clears) / My day. Replies use voice only.
//     Going back from a message dismisses it. Double-press and "Back
//     (clears)" do the same as Dismiss. "My day" keeps the message.
// Voice reply: menu "Reply by voice" records raw mic PCM (16 kHz
// s16le, g2-microphone permission), wraps it as WAV, and POSTs it to
// the companion server's /api/transcribe (STT key in Render env).
// Transcript is shown on the glasses; press sends, double-press
// cancels — replies post as Ames, so nothing sends unconfirmed.
//
// My day (the screen the app opens on): hours worked against hours
// planned for each project this week, plus today's plan.
//   - 'day': header, native list (one row per project), footer. Press
//     opens the project. Tap then long-press opens the flyout menu.
//   - 'dayDetail': one project, one line per day. Press refreshes.
//   - 'dayPlan': hours left today and today's events. Press refreshes.
//   - 'needsReply': meetings with no answer yet. Press refreshes.
//   - 'requests': Teamwork comments that wait for your answer, as a native
//     list. Press opens one. Double-press goes back to the dashboard.
//   - 'requestDetail': one request as a text page. Press refreshes the
//     list. Double-press goes back to the list. Tap then long-press opens
//     a menu: Reply by voice, Back to list.
//   Reply by voice to a request: the same recording and transcription as
//   the Slack reply. The confirm page shows the text. Press posts it as a
//   Teamwork comment through the server. Double-press cancels.
//
// Every text page that shows directions ends the same way: the body, a
// rule line of hyphens, then one direction on each line. There is no
// blank line before the rule. A status line, such as "Updated 6:47a",
// sits above the rule on the My day pages. The Teamwork request page and
// the project page show no update time, to leave room for the body. The
// page builders cut only the body. They never cut the rule or the
// directions. src/directions.ts holds the rule and the helpers.
//
// Hours and requests load together at launch and on Refresh. A press in a
// detail view reloads only that view's data. The inbox keeps its own 60 second poll. The last answer is
// cached under 'dayCache', so the dashboard draws before the network
// answers. Requests are cached the same way under 'requestsCache'. The glasses font has no right alignment, so each right-hand
// text sits in its own container.

import {
  AudioInputSource,
  CreateStartUpPageContainer,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import {
  DayError,
  dismiss,
  fetchDay,
  fetchInbox,
  fetchTeamworkRequests,
  hasReplyKey,
  markRead,
  mockDayRequested,
  pcmToWavBase64,
  postTeamworkReply,
  replyTo,
  RequestsError,
  setReplyKey,
  TeamworkReplyError,
  transcribe,
  type SlackMessage,
} from './api'
import {
  detailLines,
  footerLeft,
  footerRight,
  headerLeft,
  headerRight,
  needsReplyCountOf,
  needsReplyLines,
  normalizeDay,
  planLines,
  rowLine,
  visibleRows,
  warningLine,
  type DayResponse,
  type Freshness,
} from './day'
import {
  normalizeRequests,
  removeRequest,
  replyErrorMessage,
  replyNeedsRefresh,
  REQUEST_MENU_NAMES,
  requestDetailLines,
  requestListLines,
  requestsMenuName,
  requestsTitle,
  teamworkConfirmText,
  type RequestsResponse,
  type TeamworkRequest,
} from './requests'
import { directionsFooter, pageWithDirections } from './directions'
import { filterRecent } from './slackAge'
import { listLine, recordingText, slackConfirmText, slackDetailText } from './slackText'

const KEY_STORAGE = 'replyKey'
const REMOVED_STORAGE = 'removedIds'
const DAY_CACHE_STORAGE = 'dayCache'
const REQUESTS_CACHE_STORAGE = 'requestsCache'
const NOTICE_MS = 3000
// The dashboard shows the first warning on a third footer line only when
// the list is this short. With more rows the footer gets a "!" instead.
const MAX_ROWS_FOR_WARNING_LINE = 6
const MAX_LIST_ITEMS = 20 // firmware list limit
const MAX_TEXT_CHARS = 950 // create/rebuild text content limit is 1000

type View =
  | 'day'
  | 'dayDetail'
  | 'dayPlan'
  | 'needsReply'
  | 'requests'
  | 'requestDetail'
  | 'list'
  | 'detail'
  | 'recording'
  | 'confirm'

let bridge: EvenAppBridge | null = null
let messages: SlackMessage[] = []
// True when the age filter hid every message. The empty list then says why.
let allTooOld = false
let view: View = 'day'
let current: SlackMessage | null = null
let statusLine = 'Loading…'
let pageCreated = false
let lastPageError: string | null = null
// Messages dismissed/marked-read on the glasses. Kept locally (and
// persisted) because Slack search keeps returning mentions after a
// mark-read, and the server dismiss set is in-memory only — without
// this, refresh resurrects messages Ames already dealt with.
let removedIds = new Set<string>()
let lastPressAt = 0
let pcmChunks: Uint8Array[] = []
let pcmBytes = 0
let recordTimer: ReturnType<typeof setTimeout> | null = null
let transcript = ''
// Who gets the voice reply. The recording and transcription steps are the
// same for both. Only the page text and the send step differ.
type ReplyTarget = { kind: 'slack' } | { kind: 'teamwork'; item: TeamworkRequest }
let replyTarget: ReplyTarget = { kind: 'slack' }
// True from the press that posts a Teamwork reply until the server answers.
let teamworkPosting = false
// A voice reply problem, shown at the top of the message on the glasses.
// The phone status line is not visible while the user wears the glasses.
let detailNote = ''
const MAX_RECORD_MS = 30000

// My day state.
let dayData: DayResponse | null = null
let dayFreshness: Freshness = 'loading'
let dayError = ''
let dayLoading = false
let dayIndex = 0 // row the list last reported as highlighted
let dayDetailId: string | null = null
let dayNotice = ''
let dayNoticeTimer: ReturnType<typeof setTimeout> | null = null
// Teamwork requests state.
let requestsData: RequestsResponse | null = null
let requestsFreshness: Freshness = 'loading'
let requestsError = ''
let requestsLoading = false
let requestsIndex = 0 // list item the list last reported as highlighted
let requestDetailId: string | null = null
let lastBackAt = 0
// Describes the page that is on the glasses. When it still matches
// after new data, only the texts change, and the list keeps its place.
let renderedSig = ''

const $ = (id: string) => document.getElementById(id) as HTMLElement
const statusEl = () => $('status')

function setStatus(text: string): void {
  statusLine = text
  statusEl().textContent = text
}

function kindLabel(kind: SlackMessage['kind']): string {
  return kind === 'dm' ? 'DM' : kind === 'channel' ? 'Channel' : 'Mention'
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= max ? flat : flat.slice(0, max - 1) + '…'
}

// Like truncate, but it keeps line breaks. The My day text pages need them.
function clip(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1) + '…'
}

function headerText(): string {
  const counts = { mention: 0, dm: 0, channel: 0 }
  for (const m of messages) counts[m.kind] += 1
  return truncate(
    `Slack · ${messages.length} · @${counts.mention} DM ${counts.dm} # ${counts.channel} — ${statusLine}`,
    120,
  )
}

const MENU = {
  voice: 7,
  dismiss: 1,
  markRead: 2,
  refresh: 5,
  back: 6,
  myDay: 8,
  // Flyout menu on the My day screens.
  dayRefresh: 11,
  dayPlan: 12,
  dayDetail: 13,
  inbox: 14,
  requests: 15,
  email: 16,
  closeMenu: 17,
  needsReply: 18,
  // Menu of the request detail page.
  requestReply: 19,
  requestBack: 20,
}

function menuObject(): MenuContainerProperty {
  return new MenuContainerProperty({
    menuItems: [
      new MenuItemProperty({ itemName: 'Dismiss', itemID: MENU.dismiss }),
      new MenuItemProperty({ itemName: 'Mark read', itemID: MENU.markRead }),
      new MenuItemProperty({ itemName: 'Reply by voice', itemID: MENU.voice }),
      new MenuItemProperty({ itemName: 'Refresh', itemID: MENU.refresh }),
      new MenuItemProperty({ itemName: 'Back (clears)', itemID: MENU.back }),
      new MenuItemProperty({ itemName: 'My day', itemID: MENU.myDay }),
    ],
  })
}

// The flyout on the My day screens. Item names may be 32 UTF-8 bytes
// at most, and the firmware takes 10 items at most. "Needs reply (N)"
// appears only when N is above 0, so the menu has 7 or 8 items. The
// Requests item shows its count once the first load has answered.
function dayMenuObject(): MenuContainerProperty {
  const replies = dayData ? needsReplyCountOf(dayData) : 0
  const items = [
    new MenuItemProperty({ itemName: 'Refresh hours now', itemID: MENU.dayRefresh }),
    new MenuItemProperty({ itemName: "Today's plan", itemID: MENU.dayPlan }),
  ]
  if (replies > 0) {
    items.push(new MenuItemProperty({ itemName: `Needs reply (${replies})`, itemID: MENU.needsReply }))
  }
  items.push(
    new MenuItemProperty({ itemName: 'Project detail', itemID: MENU.dayDetail }),
    new MenuItemProperty({ itemName: 'Inbox · Slack', itemID: MENU.inbox }),
    new MenuItemProperty({ itemName: requestsMenuName(requestsData?.count), itemID: MENU.requests }),
    new MenuItemProperty({ itemName: 'Email (soon)', itemID: MENU.email }),
    new MenuItemProperty({ itemName: 'Close menu', itemID: MENU.closeMenu }),
  )
  return new MenuContainerProperty({ menuItems: items })
}

// The menu of the request detail page. The names come from requests.ts.
function requestMenuObject(): MenuContainerProperty {
  return new MenuContainerProperty({
    menuItems: [
      new MenuItemProperty({ itemName: REQUEST_MENU_NAMES[0], itemID: MENU.requestReply }),
      new MenuItemProperty({ itemName: REQUEST_MENU_NAMES[1], itemID: MENU.requestBack }),
    ],
  })
}

function listPage(): CreateStartUpPageContainer {
  const items = messages.slice(0, MAX_LIST_ITEMS)
  return new CreateStartUpPageContainer({
    containerTotalNum: 2,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: 576, height: 36,
        containerID: 1, containerName: 'header',
        content: headerText(), isEventCapture: 0,
      }),
    ],
    listObject: [
      new ListContainerProperty({
        xPosition: 0, yPosition: 40, width: 576, height: 248,
        containerID: 2, containerName: 'inbox',
        itemContainer: new ListItemContainerProperty({
          itemCount: Math.max(items.length, 1),
          itemName: items.length ? items.map((m) => listLine(m)) : [allTooOld ? 'Nothing in the last day.' : '(inbox empty)'],
        }),
        isEventCapture: 1,
      }),
    ],
    menuObject: menuObject(),
  })
}

function detailPage(msg: SlackMessage): CreateStartUpPageContainer {
  // The tidy message gets what the note, the header, and the directions leave of the page limit.
  const body = slackDetailText(msg, detailNote, MAX_TEXT_CHARS)
  return new CreateStartUpPageContainer({
    containerTotalNum: 1,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: 576, height: 288,
        paddingLength: 6,
        containerID: 1, containerName: 'detail',
        content: body, isEventCapture: 1,
      }),
    ],
    menuObject: menuObject(),
  })
}

function voicePage(): CreateStartUpPageContainer {
  const target = replyTarget
  const body =
    view === 'recording'
      ? recordingText(MAX_TEXT_CHARS)
      : target.kind === 'teamwork'
        ? teamworkConfirmText(target.item, transcript)
        : slackConfirmText(transcript, MAX_TEXT_CHARS)
  return new CreateStartUpPageContainer({
    containerTotalNum: 1,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: 576, height: 288,
        paddingLength: 6,
        containerID: 1, containerName: 'detail',
        content: body, isEventCapture: 1,
      }),
    ],
    menuObject: target.kind === 'teamwork' ? requestMenuObject() : menuObject(),
  })
}

// ---- My day pages ----

function dayList(): string[] {
  const rows = dayData ? visibleRows(dayData).slice(0, MAX_LIST_ITEMS) : []
  return rows.length ? rows.map((r) => rowLine(r)) : ['(no projects this week)']
}

// The first warning gets its own footer line when the list is short.
function dayWarningLine(): string | null {
  if (!dayData || visibleRows(dayData).length > MAX_ROWS_FOR_WARNING_LINE) return null
  return warningLine(dayData)
}

function dayFooterLeftText(): string {
  if (!dayData) return ''
  if (dayNotice) return dayNotice
  const warning = dayWarningLine()
  const base = footerLeft(dayData, { bangForWarning: !warning })
  return warning ? `${base}\n${warning}` : base
}

function dayFooterRightText(): string {
  return dayData ? footerRight(dayData, { freshness: dayFreshness }) : ''
}

// Text that decides the layout and the menu. If it is unchanged after
// new data, the page does not need a rebuild.
function daySignature(): string {
  return JSON.stringify([
    dayList(),
    dayWarningLine() !== null,
    dayData ? needsReplyCountOf(dayData) : 0,
    requestsData?.count ?? null,
  ])
}

// The header text on the left of the dashboard.
function dayHeaderLeftText(): string {
  return dayData ? headerLeft(dayData, new Date(), requestsData?.count ?? 0) : ''
}

function dayPage(): CreateStartUpPageContainer {
  const footerH = dayWarningLine() ? 66 : 36
  const footerY = 288 - footerH
  return new CreateStartUpPageContainer({
    containerTotalNum: 5,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: 288, height: 36,
        containerID: 1, containerName: 'hdrL',
        content: dayHeaderLeftText(), isEventCapture: 0,
      }),
      new TextContainerProperty({
        xPosition: 288, yPosition: 0, width: 288, height: 36,
        containerID: 2, containerName: 'hdrR',
        content: dayData ? headerRight(dayData) : '', isEventCapture: 0,
      }),
      new TextContainerProperty({
        xPosition: 0, yPosition: footerY, width: 340, height: footerH,
        containerID: 4, containerName: 'ftrL',
        content: dayFooterLeftText(), isEventCapture: 0,
      }),
      new TextContainerProperty({
        xPosition: 340, yPosition: footerY, width: 236, height: footerH,
        containerID: 5, containerName: 'ftrR',
        content: dayFooterRightText(), isEventCapture: 0,
      }),
    ],
    listObject: [
      new ListContainerProperty({
        xPosition: 0, yPosition: 38, width: 576, height: footerY - 40,
        containerID: 3, containerName: 'day',
        itemContainer: new ListItemContainerProperty({
          itemCount: dayList().length,
          itemName: dayList(),
        }),
        isEventCapture: 1,
      }),
    ],
    menuObject: dayMenuObject(),
  })
}

// Full-screen text page for My day: loading, no data, project detail,
// today's plan, and meetings to reply to. A press reaches the app as a
// textEvent, so one handler covers all of them.
function dayTextPage(body: string, menu: MenuContainerProperty = dayMenuObject()): CreateStartUpPageContainer {
  return new CreateStartUpPageContainer({
    containerTotalNum: 1,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: 576, height: 288,
        paddingLength: 6,
        containerID: 1, containerName: 'detail',
        content: clip(body, MAX_TEXT_CHARS), isEventCapture: 1,
      }),
    ],
    menuObject: menu,
  })
}

function dayEmptyPage(): CreateStartUpPageContainer {
  if (dayFreshness === 'loading') return dayTextPage('Loading hours…')
  return dayTextPage(
    `No data yet. Press to retry.${dayError ? `\n\n${dayError}` : ''}`,
  )
}

// The direction of every My day text page. Double-press always goes back,
// so the page does not list it.
const DAY_PAGE_DIRECTIONS = ['Press: refresh']

// The status lines above the rule: the update time, and a notice when there is one.
function dayPageStatus(): string[] {
  const lines = [dayFooterRightText()]
  if (dayNotice) lines.push(dayNotice)
  return lines
}

// The characters that a My day body may use. The status lines, the rule,
// and the directions keep the rest of the page limit.
function dayBodyRoom(): number {
  return MAX_TEXT_CHARS - directionsFooter(DAY_PAGE_DIRECTIONS, dayPageStatus()).length
}

// A My day text page: the body, then the status lines, the rule, and the directions.
function dayPageText(body: string): string {
  return pageWithDirections(body, DAY_PAGE_DIRECTIONS, MAX_TEXT_CHARS, dayPageStatus())
}

// The project page is the longest My day page, so it shows no update time.
// A notice, when there is one, sits above the rule.
function dayDetailPage(): CreateStartUpPageContainer {
  const row = dayData?.rows.find((r) => r.id === dayDetailId)
  if (!dayData || !row) return dayEmptyPage()
  const body = detailLines(row, dayData).join('\n')
  return dayTextPage(pageWithDirections(body, DAY_PAGE_DIRECTIONS, MAX_TEXT_CHARS, dayNotice ? [dayNotice] : []))
}

function dayPlanPage(): CreateStartUpPageContainer {
  if (!dayData) return dayEmptyPage()
  return dayTextPage(dayPageText(planLines(dayData, dayBodyRoom()).join('\n')))
}

function needsReplyPage(): CreateStartUpPageContainer {
  if (!dayData) return dayEmptyPage()
  return dayTextPage(dayPageText(needsReplyLines(dayData, dayBodyRoom()).join('\n')))
}

// ---- Teamwork requests pages ----

function requestsFooterRightText(): string {
  const base = footerRight(
    {
      hoursAt: requestsData?.fetchedAt || null,
      stale: false,
      timeZone: dayData?.timeZone ?? 'UTC',
      warnings: [],
    },
    { freshness: requestsFreshness },
  )
  return requestsData && requestsData.warnings.length > 0 ? `${base} !` : base
}

// The footer of the list page. A notice, for example "Posted to Teamwork",
// replaces the update time for a moment.
function requestsListFooterText(): string {
  return dayNotice || requestsFooterRightText()
}

// Text that decides the layout of the list. If it is unchanged after new
// data, the page does not need a rebuild.
function requestsSignature(): string {
  return JSON.stringify(requestsData ? [requestsTitle(requestsData), requestListLines(requestsData)] : null)
}

function requestsPage(data: RequestsResponse): CreateStartUpPageContainer {
  const lines = requestListLines(data)
  return new CreateStartUpPageContainer({
    containerTotalNum: 3,
    textObject: [
      new TextContainerProperty({
        xPosition: 0, yPosition: 0, width: 576, height: 36,
        containerID: 1, containerName: 'reqHdr',
        content: requestsTitle(data), isEventCapture: 0,
      }),
      new TextContainerProperty({
        xPosition: 0, yPosition: 252, width: 576, height: 36,
        containerID: 3, containerName: 'reqFtr',
        content: requestsListFooterText(), isEventCapture: 0,
      }),
    ],
    listObject: [
      new ListContainerProperty({
        xPosition: 0, yPosition: 38, width: 576, height: 212,
        containerID: 2, containerName: 'requests',
        itemContainer: new ListItemContainerProperty({
          itemCount: lines.length,
          itemName: lines,
        }),
        isEventCapture: 1,
      }),
    ],
    menuObject: dayMenuObject(),
  })
}

function requestsEmptyPage(): CreateStartUpPageContainer {
  if (requestsFreshness === 'loading') return dayTextPage('Loading requests…')
  return dayTextPage(`No data yet. Press to retry.${requestsError ? `\n\n${requestsError}` : ''}`)
}

// The whole request detail page stays within this many characters.
const REQUEST_PAGE_MAX_CHARS = 900

function requestDetailPage(): CreateStartUpPageContainer {
  const item = requestsData?.items.find((i) => i.id === requestDetailId)
  if (!requestsData || !item) return requestsEmptyPage()
  // An error note or a notice, such as "Posted to Teamwork", is the top line.
  // The page shows no update time, to leave room for the comment.
  const notes = [detailNote, dayNotice].filter((n) => n !== '')
  const note = notes.length > 0 ? `${notes.join('\n')}\n\n` : ''
  // The comment gets what the note, the head, the rule, and the directions leave of the page limit.
  const room = REQUEST_PAGE_MAX_CHARS - note.length
  return dayTextPage(
    note + requestDetailLines(item, room, dayData?.timeZone).join('\n'),
    requestMenuObject(),
  )
}

function currentPage(): CreateStartUpPageContainer {
  if ((view === 'recording' || view === 'confirm') && (current || replyTarget.kind === 'teamwork')) return voicePage()
  if (view === 'detail' && current) return detailPage(current)
  if (view === 'day') return dayData ? dayPage() : dayEmptyPage()
  if (view === 'dayDetail') return dayDetailPage()
  if (view === 'dayPlan') return dayPlanPage()
  if (view === 'needsReply') return needsReplyPage()
  if (view === 'requests') return requestsData ? requestsPage(requestsData) : requestsEmptyPage()
  if (view === 'requestDetail') return requestDetailPage()
  return listPage()
}

async function renderGlasses(): Promise<boolean> {
  renderedSig =
    view === 'day' && dayData
      ? `day:${daySignature()}`
      : view === 'requests' && requestsData
        ? `requests:${requestsSignature()}`
        : view
  if (!bridge) return false
  const page = currentPage()
  const rebuild = () =>
    bridge!.rebuildPageContainer(
      new RebuildPageContainer({
        containerTotalNum: page.containerTotalNum,
        textObject: page.textObject,
        listObject: page.listObject,
        menuObject: page.menuObject,
      }),
    )
  try {
    if (!pageCreated) {
      const result = await bridge.createStartUpPageContainer(page)
      if (result === 0) {
        pageCreated = true
        lastPageError = null
        return true
      }
      // Create can fail with 1 (invalid) when a startup page already
      // exists on the glasses — e.g. after a Vite hot-reload reset
      // this module's state while the old page stayed up. The page
      // is there; rebuild is the correct call from here on.
      if (await rebuild()) {
        pageCreated = true
        lastPageError = null
        return true
      }
      lastPageError = `glasses page create failed (${result}) and rebuild failed — wake the glasses or re-scan the QR`
      setStatus(`Glasses page create failed (${result}) — wake glasses or re-scan QR`)
      return false
    }
    if (await rebuild()) {
      lastPageError = null
      return true
    }
    // Glasses asleep/disconnected: forget the page so the next
    // render retries create+rebuild once they're back.
    pageCreated = false
    lastPageError = 'glasses page rebuild failed — wake the glasses or re-scan the QR'
    setStatus('Glasses page rebuild failed — wake glasses or re-scan QR')
    return false
  } catch (err) {
    pageCreated = false
    lastPageError = `glasses page error: ${err instanceof Error ? err.message : String(err)} — wake the glasses or re-scan the QR`
    setStatus(lastPageError)
    return false
  }
}

async function updateHeader(): Promise<void> {
  if (!bridge || !pageCreated || view !== 'list') return
  await bridge.textContainerUpgrade(
    new TextContainerUpgrade({
      containerID: 1, containerName: 'header', content: headerText(),
    }),
  )
}

// ---- My day logic ----

function isDayView(): boolean {
  return (
    view === 'day' ||
    view === 'dayDetail' ||
    view === 'dayPlan' ||
    view === 'needsReply' ||
    view === 'requests' ||
    view === 'requestDetail'
  )
}

// Plain text copy of the dashboard for the phone page. It also lets
// someone check the numbers in a desktop browser, with no glasses.
function showDayOnPhone(): void {
  const el = document.getElementById('day-summary')
  if (!el) return
  const requests = requestsData ? ['', requestsTitle(requestsData), ...requestListLines(requestsData)] : []
  if (!dayData) {
    el.textContent = [dayError || 'No hours loaded yet.', ...requests].join('\n')
    return
  }
  el.textContent = [
    `${dayHeaderLeftText()} · ${headerRight(dayData)}`,
    ...dayList(),
    dayFooterLeftText() + ' · ' + dayFooterRightText(),
    ...requests,
  ].join('\n')
}

// Change the dashboard texts in place. The list keeps its scroll
// position because it is not rebuilt.
async function updateDayTexts(): Promise<boolean> {
  if (!bridge) return false
  const upgrade = (containerID: number, containerName: string, content: string) =>
    bridge!.textContainerUpgrade(new TextContainerUpgrade({ containerID, containerName, content }))
  try {
    const done = await Promise.all([
      upgrade(1, 'hdrL', dayHeaderLeftText()),
      upgrade(2, 'hdrR', dayData ? headerRight(dayData) : ''),
      upgrade(4, 'ftrL', dayFooterLeftText()),
      upgrade(5, 'ftrR', dayFooterRightText()),
    ])
    return done.every(Boolean)
  } catch {
    return false
  }
}

// Change the title and footer of the request list in place.
async function updateRequestsTexts(): Promise<boolean> {
  if (!bridge || !requestsData) return false
  const upgrade = (containerID: number, containerName: string, content: string) =>
    bridge!.textContainerUpgrade(new TextContainerUpgrade({ containerID, containerName, content }))
  try {
    const done = await Promise.all([
      upgrade(1, 'reqHdr', requestsTitle(requestsData)),
      upgrade(3, 'reqFtr', requestsListFooterText()),
    ])
    return done.every(Boolean)
  } catch {
    return false
  }
}

// Draw the My day view that is on screen. If only texts changed, update
// them in place. Otherwise rebuild the page.
async function renderDayNow(): Promise<void> {
  showDayOnPhone()
  if (!isDayView()) return
  if (view === 'day' && dayData && pageCreated && renderedSig === `day:${daySignature()}`) {
    if (await updateDayTexts()) return
  }
  if (view === 'requests' && requestsData && pageCreated && renderedSig === `requests:${requestsSignature()}`) {
    if (await updateRequestsTexts()) return
  }
  await renderGlasses()
}

// Hours and requests load in parallel, and both draw the page when they
// finish. The draws run one after the other, so two page rebuilds never
// overlap.
let renderChain: Promise<void> = Promise.resolve()
function renderDay(): Promise<void> {
  const run = renderChain.then(renderDayNow, renderDayNow)
  renderChain = run.catch(() => undefined)
  return run
}

async function loadDayCache(): Promise<void> {
  let raw = ''
  try { raw = (await bridge?.getLocalStorage(DAY_CACHE_STORAGE)) || '' } catch { /* ignore */ }
  if (!raw) {
    try { raw = window.localStorage.getItem(DAY_CACHE_STORAGE) || '' } catch { /* ignore */ }
  }
  if (!raw) return
  try {
    const cached = normalizeDay(JSON.parse(raw))
    if (cached) dayData = cached
  } catch { /* start without a cache */ }
}

async function persistDay(): Promise<void> {
  if (!dayData) return
  const json = JSON.stringify(dayData)
  try { window.localStorage.setItem(DAY_CACHE_STORAGE, json) } catch { /* ignore */ }
  await bridge?.setLocalStorage(DAY_CACHE_STORAGE, json).catch(() => undefined)
}

// Fetch hours. Cached numbers stay on screen while the request runs,
// and stay if it fails. The footer says which one the numbers are.
async function refreshDay(reason: string): Promise<void> {
  if (dayLoading) return
  dayLoading = true
  dayFreshness = 'loading'
  dayError = ''
  await renderDay()
  try {
    const data = normalizeDay(await fetchDay())
    if (!data) throw new DayError('offline', 'Day: unexpected response')
    dayData = data
    dayFreshness = 'fresh'
    await persistDay()
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    dayFreshness = err instanceof DayError && err.kind === 'notConfigured' ? 'notConfigured' : 'offline'
    dayError = message
    setStatus(`My day (${reason}): ${message}`)
  } finally {
    dayLoading = false
  }
  if (dayDetailId && !dayData?.rows.some((r) => r.id === dayDetailId)) {
    // The project is gone from the new data. Go back to the list.
    dayDetailId = null
    if (view === 'dayDetail') view = 'day'
  }
  await renderDay()
}

async function loadRequestsCache(): Promise<void> {
  let raw = ''
  try { raw = (await bridge?.getLocalStorage(REQUESTS_CACHE_STORAGE)) || '' } catch { /* ignore */ }
  if (!raw) {
    try { raw = window.localStorage.getItem(REQUESTS_CACHE_STORAGE) || '' } catch { /* ignore */ }
  }
  if (!raw) return
  try {
    const cached = normalizeRequests(JSON.parse(raw))
    if (cached) requestsData = cached
  } catch { /* start without a cache */ }
}

async function persistRequests(): Promise<void> {
  if (!requestsData) return
  const json = JSON.stringify(requestsData)
  try { window.localStorage.setItem(REQUESTS_CACHE_STORAGE, json) } catch { /* ignore */ }
  await bridge?.setLocalStorage(REQUESTS_CACHE_STORAGE, json).catch(() => undefined)
}

// Fetch the Teamwork requests. Cached requests stay on screen while the
// request runs, and stay if it fails. The footer says which one they are.
async function refreshRequests(reason: string): Promise<void> {
  if (requestsLoading) return
  requestsLoading = true
  requestsFreshness = 'loading'
  requestsError = ''
  await renderDay()
  try {
    const data = normalizeRequests(await fetchTeamworkRequests())
    if (!data) throw new RequestsError('offline', 'Requests: unexpected response')
    requestsData = data
    requestsFreshness = 'fresh'
    await persistRequests()
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    requestsFreshness = err instanceof DayError && err.kind === 'notConfigured' ? 'notConfigured' : 'offline'
    requestsError = message
    setStatus(`Requests (${reason}): ${message}`)
  } finally {
    requestsLoading = false
  }
  if (requestDetailId && !requestsData?.items.some((i) => i.id === requestDetailId)) {
    // The request is gone from the new data. Go back to the list.
    requestDetailId = null
    if (view === 'requestDetail') view = 'requests'
  }
  await renderDay()
}

// Hours and requests load together. One failing does not stop the other.
async function refreshAll(reason: string): Promise<void> {
  await Promise.allSettled([refreshDay(reason), refreshRequests(reason)])
}

async function backToDay(): Promise<void> {
  view = 'day'
  current = null
  dayDetailId = null
  requestDetailId = null
  showSelectedOnPhone()
  await renderGlasses()
}

async function openDayDetail(index: number): Promise<void> {
  // The list shows only the visible rows, so the index counts those.
  const row = dayData ? visibleRows(dayData)[index] : undefined
  if (!row) return
  dayIndex = index
  dayDetailId = row.id
  view = 'dayDetail'
  // A press can reach the app twice. Stop the second one from
  // counting as a refresh press on the new page.
  lastPressAt = Date.now()
  await renderGlasses()
}

async function openDayPlan(): Promise<void> {
  view = 'dayPlan'
  await renderGlasses()
}

async function openNeedsReply(): Promise<void> {
  view = 'needsReply'
  await renderGlasses()
}

async function openRequests(): Promise<void> {
  view = 'requests'
  requestDetailId = null
  await renderGlasses()
}

async function openRequestDetail(index: number): Promise<void> {
  const item = requestsData?.items[index]
  if (!item) return
  requestsIndex = index
  requestDetailId = item.id
  detailNote = ''
  view = 'requestDetail'
  // Stop a second copy of the press from refreshing the new page.
  lastPressAt = Date.now()
  await renderGlasses()
}

// A double-press can arrive twice. The second copy must not also leave the list.
function backToRequests(): void {
  const now = Date.now()
  if (now - lastBackAt < 600) return
  lastBackAt = now
  view = 'requests'
  requestDetailId = null
  detailNote = ''
  void renderGlasses()
}

// One-line notice for the "(soon)" menu item. The dashboard footer
// shows it for a moment. Text pages show it on their last line.
function showNotice(text: string): void {
  dayNotice = text
  if (dayNoticeTimer) clearTimeout(dayNoticeTimer)
  dayNoticeTimer = setTimeout(() => {
    dayNotice = ''
    dayNoticeTimer = null
    void renderDay()
  }, NOTICE_MS)
  void renderDay()
}

function showSelectedOnPhone(): void {
  $('selected').textContent = current
    ? `${kindLabel(current.kind)} · ${current.author} · ${current.channel} · ${current.time}\n${current.text}`
    : 'No message open on the glasses yet.'
}

async function refresh(reason: string): Promise<void> {
  try {
    const inbox = await fetchInbox()
    const notRemoved = inbox.messages.filter((m) => !removedIds.has(m.id))
    messages = filterRecent(notRemoved)
    // The list says "Nothing in the last day." only when age hid every message.
    allTooOld = messages.length === 0 && notRemoved.length > 0
    if (view === 'list') await renderGlasses()
    else await updateHeader()
    setStatus(
      (inbox.error
        ? `Server: ${inbox.error}`
        : `${messages.length} message(s) · ${new Date().toLocaleTimeString()}`) +
        (lastPageError ? ` · ${lastPageError}` : ''),
    )
  } catch (err) {
    // Render free tier cold-starts in 30-60s; keep the old list and retry.
    setStatus(`${reason}: ${err instanceof Error ? err.message : String(err)} — retrying`)
    if (!hasReplyKey()) {
      messages = []
      allTooOld = false
      // Only redraw the inbox if it is on screen. The dashboard has its
      // own "Not set up" footer, and this must not pull the user off it.
      if (view === 'list') await renderGlasses()
    }
    setTimeout(() => void refresh('retry'), 15000)
  }
}

async function openMessage(index: number): Promise<void> {
  const msg = messages[index]
  if (!msg) return
  current = msg
  view = 'detail'
  detailNote = ''
  showSelectedOnPhone()
  await renderGlasses()
}

async function backToList(): Promise<void> {
  view = 'list'
  current = null
  showSelectedOnPhone()
  await renderGlasses()
}

// Leave the open message for the list and dismiss it. This is the same
// removal as the Dismiss menu item. The server sync runs after the
// return to the list, so a slow server never holds up the glasses.
// A double-press can arrive as both a textEvent and a sysEvent, so a
// second call within 900 ms does nothing.
function backAndClear(): void {
  if (view !== 'detail') {
    void backToList()
    return
  }
  const now = Date.now()
  if (now - lastPressAt < 900) return
  lastPressAt = now
  void actOnCurrent('Dismiss', dismiss)
}

async function persistRemoved(): Promise<void> {
  const ids = [...removedIds].slice(-1000)
  removedIds = new Set(ids)
  try { window.localStorage.setItem(REMOVED_STORAGE, JSON.stringify(ids)) } catch { /* ignore */ }
  await bridge?.setLocalStorage(REMOVED_STORAGE, JSON.stringify(ids)).catch(() => undefined)
}

async function actOnCurrent(action: string, fn: (m: SlackMessage) => Promise<void>): Promise<void> {
  if (!current) {
    setStatus(`${action}: open a message first`)
    return
  }
  const msg = current
  const removes = action === 'Dismiss' || action === 'Mark read'
  if (removes) {
    // Optimistic: gone from the glasses immediately, whatever Slack
    // or the server says (mark-read scopes may be missing; the key
    // may not be entered yet). Server sync is best-effort after.
    removedIds.add(msg.id)
    messages = messages.filter((m) => m.id !== msg.id)
    await persistRemoved()
    await backToList()
  }
  if (!hasReplyKey()) {
    setStatus(removes
      ? `${action}: removed here — enter reply key on phone to sync`
      : `${action}: enter reply key on phone first`)
    return
  }
  try {
    await fn(msg)
    setStatus(`${action} done`)
  } catch (err) {
    // Surface on phone status + list header; message stays removed
    // locally for dismiss/mark-read even if Slack-side sync failed.
    setStatus(`${action} sync failed: ${err instanceof Error ? err.message : String(err)}${removes ? ' (removed here)' : ''}`)
  }
  if (view === 'list') await renderGlasses()
}

function normalizePcm(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw
  if (Array.isArray(raw)) return Uint8Array.from(raw as number[])
  if (typeof raw === 'string') {
    try {
      const bin = atob(raw)
      const out = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
      return out
    } catch { return null }
  }
  return null
}

// Tell the user about a voice problem on the phone and on the glasses.
// Replies are voice only, so a failed start must not leave a silent screen.
async function noteOnDetail(text: string): Promise<void> {
  setStatus(text)
  detailNote = text
  if (view === 'detail' || view === 'requestDetail') await renderGlasses()
}

// Go back from a reply step to the page that started it. A request that
// left the list in the meantime sends you to the list.
function endReply(): void {
  const target = replyTarget
  replyTarget = { kind: 'slack' }
  if (target.kind === 'teamwork') {
    const id = target.item.id
    const inList = requestsData?.items.some((i) => i.id === id) ?? false
    requestDetailId = inList ? id : null
    view = inList ? 'requestDetail' : 'requests'
  } else {
    view = current ? 'detail' : 'list'
  }
}

// In mock mode a Teamwork reply uses a fixed text and calls no server.
// The simulator has no spoken audio.
function isMockTeamworkReply(): boolean {
  return replyTarget.kind === 'teamwork' && mockDayRequested()
}

async function startVoiceReply(target: ReplyTarget = { kind: 'slack' }): Promise<void> {
  const teamwork = target.kind === 'teamwork'
  if (!teamwork && !current) { setStatus('Voice reply: open a message first'); return }
  if (!bridge) { await noteOnDetail('Voice reply: no Even bridge'); return }
  if (!hasReplyKey() && !(teamwork && mockDayRequested())) {
    await noteOnDetail(teamwork ? 'Enter reply key on phone first' : 'Voice reply: enter reply key on phone first')
    return
  }
  replyTarget = target
  detailNote = ''
  pcmChunks = []
  pcmBytes = 0
  transcript = ''
  view = 'recording'
  await renderGlasses()
  const ok = await bridge.audioControl(true, AudioInputSource.Glasses).catch(() => false)
  if (!ok && !isMockTeamworkReply()) {
    endReply()
    await noteOnDetail('Voice reply: could not open glasses mic (permission?)')
    return
  }
  setStatus('Recording voice reply… press to stop')
  recordTimer = setTimeout(() => void stopVoiceReply(), MAX_RECORD_MS)
}

async function cancelVoiceReply(note: string): Promise<void> {
  if (recordTimer) { clearTimeout(recordTimer); recordTimer = null }
  await bridge?.audioControl(false).catch(() => false)
  pcmChunks = []
  transcript = ''
  endReply()
  setStatus(note)
  detailNote = view === 'detail' || view === 'requestDetail' ? note : ''
  await renderGlasses()
}

async function stopVoiceReply(): Promise<void> {
  if (view !== 'recording') return
  if (recordTimer) { clearTimeout(recordTimer); recordTimer = null }
  await bridge?.audioControl(false).catch(() => false)
  const mockReply = isMockTeamworkReply()
  // <0.3s of 16 kHz s16le audio is a mis-tap, not speech.
  if (pcmBytes < 9600 && !mockReply) {
    await cancelVoiceReply('Voice reply: too short — nothing recorded')
    return
  }
  setStatus('Transcribing…')
  view = 'confirm'
  transcript = 'Transcribing…'
  await renderGlasses()
  try {
    transcript = mockReply
      ? (await import('./requestsMock')).MOCK_VOICE_TRANSCRIPT
      : await transcribe(pcmToWavBase64(pcmChunks))
    pcmChunks = []
    setStatus(`Heard: “${transcript}” — press on glasses to ${replyTarget.kind === 'teamwork' ? 'post' : 'send'}`)
    await renderGlasses()
  } catch (err) {
    await cancelVoiceReply(err instanceof Error ? err.message : String(err))
  }
}

async function sendVoiceReply(): Promise<void> {
  if (view !== 'confirm' || !transcript || transcript === 'Transcribing…') return
  const text = transcript
  const target = replyTarget
  transcript = ''
  if (target.kind === 'teamwork') {
    await sendTeamworkReply(target.item, text)
    return
  }
  view = 'detail'
  await actOnCurrent('Voice reply', (m) => replyTo(m, text))
  if (view === 'detail') await renderGlasses()
}

// Post the confirmed text as a Teamwork comment. The whole text goes to
// the server, also when the confirm page showed only the start of it.
// Only one post runs at a time. A press can arrive twice, and
// sendVoiceReply has already cleared the transcript, so the second one
// does nothing.
async function sendTeamworkReply(item: TeamworkRequest, text: string): Promise<void> {
  if (teamworkPosting) return
  teamworkPosting = true
  endReply()
  setStatus('Posting to Teamwork…')
  if (view === 'requestDetail') {
    detailNote = 'Posting to Teamwork…'
    await renderGlasses()
  }
  const onThisDetail = () => view === 'requestDetail' && requestDetailId === item.id
  try {
    const result = await postTeamworkReply(item, text)
    teamworkPosting = false
    const done = result.mock ? 'Posted (mock)' : 'Posted to Teamwork'
    // The request is answered. Remove it here and in the cache. The count
    // in the list title, the dashboard header, and the flyout comes from
    // requestsData, so it goes down with it.
    if (requestsData) {
      requestsData = removeRequest(requestsData, item.id)
      await persistRequests()
    }
    detailNote = ''
    if (onThisDetail()) {
      view = 'requests'
      requestDetailId = null
    }
    setStatus(done)
    showNotice(done)
  } catch (err) {
    teamworkPosting = false
    const status = err instanceof TeamworkReplyError ? err.status : 0
    const message = err instanceof TeamworkReplyError ? err.message : replyErrorMessage(0)
    setStatus(message)
    if (onThisDetail()) {
      detailNote = message
      await renderGlasses()
    }
    // After a 403 or 409 the list is out of date. Load it again. The
    // request can leave the list, and then the page goes back to the list.
    if (replyNeedsRefresh(status)) await refreshRequests('reply')
    if (!onThisDetail()) showNotice(message)
  }
}

function startTeamworkReply(): void {
  const item = requestsData?.items.find((i) => i.id === requestDetailId)
  if (view !== 'requestDetail' || !item) return
  void startVoiceReply({ kind: 'teamwork', item })
}

function pressMarkRead(): void {
  // A press may surface as both textEvent and sysEvent; act once.
  const now = Date.now()
  if (now - lastPressAt < 900) return
  lastPressAt = now
  void actOnCurrent('Mark read', markRead)
}

function pressAction(): void {
  const now = Date.now()
  if (now - lastPressAt < 900) return
  if (view === 'recording') { lastPressAt = now; void stopVoiceReply() }
  else if (view === 'confirm') { lastPressAt = now; void sendVoiceReply() }
  else if (view === 'detail') pressMarkRead()
  else if (view === 'dayDetail' || view === 'dayPlan' || view === 'needsReply') {
    lastPressAt = now
    void refreshDay('press')
  } else if (view === 'day' && !dayData) {
    // The no-data page is text, so a press lands here.
    lastPressAt = now
    void refreshDay('press')
  } else if (view === 'requestDetail' || (view === 'requests' && !requestsData)) {
    lastPressAt = now
    void refreshRequests('press')
  }
}

function doublePressAction(): void {
  if (view === 'recording' || view === 'confirm') {
    void cancelVoiceReply('Voice reply cancelled')
  } else if (view === 'detail') {
    backAndClear()
  } else if (view === 'dayDetail' || view === 'dayPlan' || view === 'needsReply') {
    void backToDay()
  } else if (view === 'requestDetail') {
    backToRequests()
  } else if (view === 'requests') {
    void backToDay()
  } else if (view === 'day') {
    // Only the no-data text page gets here. The list sends double-press
    // as a sysEvent. Same exit dialog as the inbox.
    void bridge?.shutDownPageContainer(1)
  }
}

function onGlassesEvent(event: {
  listEvent?: { eventType?: OsEventTypeList; currentSelectItemIndex?: number }
  textEvent?: { eventType?: OsEventTypeList }
  sysEvent?: { eventType?: OsEventTypeList }
  menuItemClickEvent?: { itemID?: number }
  audioEvent?: { audioPcm?: unknown }
}): void {
  if (event.audioEvent) {
    if (view === 'recording') {
      const chunk = normalizePcm(event.audioEvent.audioPcm)
      if (chunk) { pcmChunks.push(chunk); pcmBytes += chunk.length }
    }
    return
  }
  if (event.menuItemClickEvent) {
    switch (event.menuItemClickEvent.itemID) {
      case MENU.voice:
        if (view === 'detail') void startVoiceReply()
        break
      case MENU.requestReply:
        startTeamworkReply()
        break
      case MENU.requestBack:
        if (view === 'requestDetail') backToRequests()
        break
      case MENU.dismiss:
        void actOnCurrent('Dismiss', dismiss)
        break
      case MENU.markRead:
        void actOnCurrent('Mark read', markRead)
        break
      case MENU.refresh:
        void refresh('menu')
        break
      case MENU.back:
        backAndClear()
        break
      case MENU.myDay:
        if (view === 'list' || view === 'detail') void backToDay()
        break
      case MENU.dayRefresh:
        void refreshAll('menu')
        break
      case MENU.dayPlan:
        if (isDayView()) void openDayPlan()
        break
      case MENU.needsReply:
        if (isDayView()) void openNeedsReply()
        break
      case MENU.dayDetail:
        if (isDayView()) void openDayDetail(dayIndex)
        break
      case MENU.inbox:
        if (isDayView()) void backToList()
        break
      case MENU.requests:
        if (isDayView()) void openRequests()
        break
      case MENU.email:
        if (isDayView()) showNotice('Coming soon')
        break
      case MENU.closeMenu:
        // The firmware closes the menu when an item is chosen.
        break
    }
    return
  }

  // Detail page press: the event-capture container is text, so a
  // ring/temple single press lands here, not in sysEvent.
  if (event.textEvent) {
    const type = event.textEvent.eventType ?? OsEventTypeList.CLICK_EVENT
    if (type === OsEventTypeList.CLICK_EVENT) pressAction()
    else if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) doublePressAction()
    return
  }

  if (event.listEvent) {
    const type = event.listEvent.eventType ?? OsEventTypeList.CLICK_EVENT
    const index = event.listEvent.currentSelectItemIndex
    if (view === 'day') {
      // Remember the highlighted row for the "Project detail" menu item.
      if (typeof index === 'number') dayIndex = index
      if (type === OsEventTypeList.CLICK_EVENT) void openDayDetail(index ?? 0)
    } else if (view === 'requests') {
      // Remember the highlighted item. A press opens it.
      if (typeof index === 'number') requestsIndex = index
      if (type === OsEventTypeList.CLICK_EVENT) void openRequestDetail(index ?? requestsIndex)
    } else if (type === OsEventTypeList.CLICK_EVENT && view === 'list') {
      void openMessage(index ?? 0)
    }
    return
  }

  const sys = event.sysEvent
  if (!sys) return
  const type = sys.eventType ?? OsEventTypeList.CLICK_EVENT
  if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    if (view === 'list' || view === 'day') {
      // Root page: mode 1 = system exit-confirmation dialog (QA requirement).
      void bridge?.shutDownPageContainer(1)
    } else doublePressAction()
  } else if (type === OsEventTypeList.CLICK_EVENT) {
    pressAction()
  }
}

async function initBridge(): Promise<void> {
  // In a plain desktop browser there is no bridge; run phone-only so
  // the page still works for key entry. In the simulator and on
  // hardware waitForEvenAppBridge resolves.
  bridge = await Promise.race([
    waitForEvenAppBridge(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
  ])
  if (!bridge) {
    setStatus('No Even bridge (browser preview) — phone UI only')
    return
  }
  bridge.onEvenHubEvent(onGlassesEvent)
  const saved =
    (await bridge.getLocalStorage(KEY_STORAGE).catch(() => '')) ||
    window.localStorage.getItem(KEY_STORAGE) ||
    ''
  const savedRemoved = await bridge.getLocalStorage(REMOVED_STORAGE).catch(() => '')
  try {
    const ids = JSON.parse(savedRemoved || window.localStorage.getItem(REMOVED_STORAGE) || '[]') as string[]
    if (Array.isArray(ids)) removedIds = new Set(ids)
  } catch { /* start fresh */ }
  if (saved) {
    setReplyKey(saved)
    ;($('key') as HTMLInputElement).placeholder = 'Key saved — enter to replace'
  }
}

function wirePhoneUi(): void {
  $('save-key').addEventListener('click', () => {
    void (async () => {
      const input = $('key') as HTMLInputElement
      const key = input.value.trim()
      if (!key) return
      // Persist first, glasses page second: saving the key must
      // never depend on (or be reported as failed by) a page
      // create/rebuild — e.g. glasses asleep, or a startup page
      // already existing after a hot-reload.
      setReplyKey(key)
      input.value = ''
      try { window.localStorage.setItem(KEY_STORAGE, key) } catch { /* ignore */ }
      await bridge?.setLocalStorage(KEY_STORAGE, key).catch(() => undefined)
      ;($('key') as HTMLInputElement).placeholder = 'Key saved — enter to replace'
      void refreshAll('key saved')
      await refresh('key saved')
      setStatus(
        lastPageError
          ? `Reply key saved — ${lastPageError}`
          : `Reply key saved · ${messages.length} message(s)`,
      )
    })()
  })
  $('refresh').addEventListener('click', () => void refresh('manual'))
  $('refresh-day').addEventListener('click', () => void refreshAll('manual'))
  $('send').addEventListener('click', () => {
    const box = $('reply') as HTMLTextAreaElement
    const text = box.value.trim()
    if (!current) {
      setStatus('Open a message on the glasses first')
      return
    }
    if (!text) return
    void actOnCurrent('Reply', (m) => replyTo(m, text)).then(() => {
      box.value = ''
    })
  })
}

async function main(): Promise<void> {
  wirePhoneUi()
  await initBridge()
  // Draw the dashboard from the last answer first. Fresh hours replace
  // it when the request finishes.
  await loadDayCache()
  await loadRequestsCache()
  await renderGlasses()
  showDayOnPhone()
  void refreshAll('load')
  await refresh('load')
  setInterval(() => void refresh('poll'), 60000)
}

void main()
