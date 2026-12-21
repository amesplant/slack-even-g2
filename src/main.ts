// Slack Inbox for Even Realities G2 (Even Hub).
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
//     menu (tap then long-press) = Dismiss / quick replies / Refresh
// Voice reply: menu "Reply by voice" records raw mic PCM (16 kHz
// s16le, g2-microphone permission), wraps it as WAV, and POSTs it to
// the companion server's /api/transcribe (STT key in Render env).
// Transcript is shown on the glasses; press sends, double-press
// cancels — replies post as Ames, so nothing sends unconfirmed.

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
  dismiss,
  fetchInbox,
  hasReplyKey,
  markRead,
  pcmToWavBase64,
  replyTo,
  setReplyKey,
  transcribe,
  type SlackMessage,
} from './api'

const KEY_STORAGE = 'replyKey'
const REMOVED_STORAGE = 'removedIds'
const MAX_LIST_ITEMS = 20 // firmware list limit
const MAX_ITEM_BYTES = 63 // firmware list item limit (bytes, per simulator changelog)
const MAX_TEXT_CHARS = 950 // create/rebuild text content limit is 1000

type View = 'list' | 'detail' | 'recording' | 'confirm'

let bridge: EvenAppBridge | null = null
let messages: SlackMessage[] = []
let view: View = 'list'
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
const MAX_RECORD_MS = 30000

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

function listItemName(msg: SlackMessage): string {
  const flat = `${kindLabel(msg.kind)} · ${msg.author}: ${msg.text}`.replace(/\s+/g, ' ').trim()
  const enc = new TextEncoder()
  if (enc.encode(flat).length <= MAX_ITEM_BYTES) return flat
  let out = flat
  while (enc.encode(out + '…').length > MAX_ITEM_BYTES) out = out.slice(0, -1)
  return out + '…'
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
  quickOnIt: 3,
  quickThanks: 4,
  refresh: 5,
  back: 6,
}

function menuObject(): MenuContainerProperty {
  return new MenuContainerProperty({
    menuItems: [
      new MenuItemProperty({ itemName: 'Reply by voice', itemID: MENU.voice }),
      new MenuItemProperty({ itemName: 'Dismiss', itemID: MENU.dismiss }),
      new MenuItemProperty({ itemName: 'Mark read', itemID: MENU.markRead }),
      new MenuItemProperty({ itemName: 'Reply: On it', itemID: MENU.quickOnIt }),
      new MenuItemProperty({ itemName: 'Reply: Thanks', itemID: MENU.quickThanks }),
      new MenuItemProperty({ itemName: 'Refresh', itemID: MENU.refresh }),
      new MenuItemProperty({ itemName: 'Back to list', itemID: MENU.back }),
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
          itemName: items.length ? items.map(listItemName) : ['(inbox empty)'],
        }),
        isEventCapture: 1,
      }),
    ],
    menuObject: menuObject(),
  })
}

function detailPage(msg: SlackMessage): CreateStartUpPageContainer {
  const body = truncate(
    `${kindLabel(msg.kind)} · ${msg.author} · ${msg.channel} · ${msg.time}\n\n${msg.text}\n\n` +
      'Press: mark read · Double-press: back · Menu: voice reply / dismiss',
    MAX_TEXT_CHARS,
  )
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
  const body = truncate(
    view === 'recording'
      ? '● Recording… speak now.\n\nPress: stop and transcribe · Double-press: cancel'
      : `Send this reply?\n\n“${transcript}”\n\nPress: send · Double-press: cancel`,
    MAX_TEXT_CHARS,
  )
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

async function renderGlasses(): Promise<boolean> {
  if (!bridge) return false
  const page =
    (view === 'recording' || view === 'confirm') && current
      ? voicePage()
      : view === 'detail' && current
        ? detailPage(current)
        : listPage()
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

function showSelectedOnPhone(): void {
  $('selected').textContent = current
    ? `${kindLabel(current.kind)} · ${current.author} · ${current.channel} · ${current.time}\n${current.text}`
    : 'No message open on the glasses yet.'
}

async function refresh(reason: string): Promise<void> {
  try {
    const inbox = await fetchInbox()
    messages = inbox.messages.filter((m) => !removedIds.has(m.id))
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
      view = 'list'
      await renderGlasses()
    }
    setTimeout(() => void refresh('retry'), 15000)
  }
}

async function openMessage(index: number): Promise<void> {
  const msg = messages[index]
  if (!msg) return
  current = msg
  view = 'detail'
  showSelectedOnPhone()
  await renderGlasses()
}

async function backToList(): Promise<void> {
  view = 'list'
  current = null
  showSelectedOnPhone()
  await renderGlasses()
}

async function persistRemoved(): Promise<void> {
  const ids = [...removedIds].slice(-200)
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

async function startVoiceReply(): Promise<void> {
  if (!current) { setStatus('Voice reply: open a message first'); return }
  if (!bridge) { setStatus('Voice reply: no Even bridge'); return }
  if (!hasReplyKey()) {
    setStatus('Voice reply: enter reply key on phone first')
    return
  }
  pcmChunks = []
  pcmBytes = 0
  transcript = ''
  view = 'recording'
  await renderGlasses()
  const ok = await bridge.audioControl(true, AudioInputSource.Glasses).catch(() => false)
  if (!ok) {
    view = 'detail'
    setStatus('Voice reply: could not open glasses mic (permission?)')
    await renderGlasses()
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
  view = current ? 'detail' : 'list'
  setStatus(note)
  await renderGlasses()
}

async function stopVoiceReply(): Promise<void> {
  if (view !== 'recording') return
  if (recordTimer) { clearTimeout(recordTimer); recordTimer = null }
  await bridge?.audioControl(false).catch(() => false)
  // <0.3s of 16 kHz s16le audio is a mis-tap, not speech.
  if (pcmBytes < 9600) {
    await cancelVoiceReply('Voice reply: too short — nothing recorded')
    return
  }
  setStatus('Transcribing…')
  view = 'confirm'
  transcript = 'Transcribing…'
  await renderGlasses()
  try {
    transcript = await transcribe(pcmToWavBase64(pcmChunks))
    pcmChunks = []
    setStatus(`Heard: “${transcript}” — press on glasses to send`)
    await renderGlasses()
  } catch (err) {
    await cancelVoiceReply(err instanceof Error ? err.message : String(err))
  }
}

async function sendVoiceReply(): Promise<void> {
  if (view !== 'confirm' || !transcript || transcript === 'Transcribing…') return
  const text = transcript
  transcript = ''
  view = 'detail'
  await actOnCurrent('Voice reply', (m) => replyTo(m, text))
  if (view === 'detail') await renderGlasses()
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
}

function doublePressAction(): void {
  if (view === 'recording' || view === 'confirm') {
    void cancelVoiceReply('Voice reply cancelled')
  } else if (view === 'detail') {
    void backToList()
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
      case MENU.dismiss:
        void actOnCurrent('Dismiss', dismiss)
        break
      case MENU.markRead:
        void actOnCurrent('Mark read', markRead)
        break
      case MENU.quickOnIt:
        void actOnCurrent('Reply', (m) => replyTo(m, 'On it'))
        break
      case MENU.quickThanks:
        void actOnCurrent('Reply', (m) => replyTo(m, 'Thanks!'))
        break
      case MENU.refresh:
        void refresh('menu')
        break
      case MENU.back:
        void backToList()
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
    if (type === OsEventTypeList.CLICK_EVENT && view === 'list') {
      void openMessage(event.listEvent.currentSelectItemIndex ?? 0)
    }
    return
  }

  const sys = event.sysEvent
  if (!sys) return
  const type = sys.eventType ?? OsEventTypeList.CLICK_EVENT
  if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    if (view === 'list') {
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
      await refresh('key saved')
      setStatus(
        lastPageError
          ? `Reply key saved — ${lastPageError}`
          : `Reply key saved · ${messages.length} message(s)`,
      )
    })()
  })
  $('refresh').addEventListener('click', () => void refresh('manual'))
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
  await renderGlasses()
  await refresh('load')
  setInterval(() => void refresh('poll'), 60000)
}

void main()
