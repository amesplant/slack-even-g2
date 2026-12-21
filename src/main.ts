// Slack Inbox for Even Realities G2 (Even Hub).
//
// The phone WebView page (index.html) handles reply-key entry and
// typed replies; the glasses render native containers on the
// 576x288 monochrome canvas:
//   - List page: header text + native list (swipe = move focus,
//     press = open, double-press = exit dialog on root page)
//   - Detail page: full text container (firmware scrolls overflow),
//     press = mark read + back, double-press = back, contextual
//     menu (tap then long-press) = Dismiss / quick replies / Refresh
// Voice reply is not wired up: the SDK exposes raw mic PCM only, no
// speech-recognition API, so replies are typed on the phone or sent
// as canned quick replies from the glasses menu.

import {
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
  replyTo,
  setReplyKey,
  type SlackMessage,
} from './api'

const KEY_STORAGE = 'replyKey'
const MAX_LIST_ITEMS = 20 // firmware list limit
const MAX_ITEM_BYTES = 63 // firmware list item limit (bytes, per simulator changelog)
const MAX_TEXT_CHARS = 950 // create/rebuild text content limit is 1000

type View = 'list' | 'detail'

let bridge: EvenAppBridge | null = null
let messages: SlackMessage[] = []
let view: View = 'list'
let current: SlackMessage | null = null
let statusLine = 'Loading…'
let pageCreated = false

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
      'Press: mark read · Double-press: back · Menu: dismiss / quick reply',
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

async function renderGlasses(): Promise<void> {
  if (!bridge) return
  const page = view === 'detail' && current ? detailPage(current) : listPage()
  if (!pageCreated) {
    const result = await bridge.createStartUpPageContainer(page)
    pageCreated = result === 0
    if (!pageCreated) setStatus(`Glasses page create failed (${result})`)
  } else {
    await bridge.rebuildPageContainer(
      new RebuildPageContainer({
        containerTotalNum: page.containerTotalNum,
        textObject: page.textObject,
        listObject: page.listObject,
        menuObject: page.menuObject,
      }),
    )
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
    messages = inbox.messages
    setStatus(
      inbox.error
        ? `Server: ${inbox.error}`
        : `${messages.length} message(s) · ${new Date().toLocaleTimeString()}`,
    )
    if (view === 'list') await renderGlasses()
    else await updateHeader()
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

async function actOnCurrent(action: string, fn: (m: SlackMessage) => Promise<void>): Promise<void> {
  if (!current) {
    setStatus(`${action}: open a message first`)
    return
  }
  const msg = current
  try {
    await fn(msg)
    setStatus(`${action} done`)
    if (action === 'Dismiss' || action === 'Mark read') {
      messages = messages.filter((m) => m.id !== msg.id)
      await backToList()
    }
    void refresh(action)
  } catch (err) {
    setStatus(`${action} failed: ${err instanceof Error ? err.message : String(err)}`)
    await renderGlasses()
  }
}

function onGlassesEvent(event: {
  listEvent?: { eventType?: OsEventTypeList; currentSelectItemIndex?: number }
  sysEvent?: { eventType?: OsEventTypeList }
  menuItemClickEvent?: { itemID?: number }
}): void {
  if (event.menuItemClickEvent) {
    switch (event.menuItemClickEvent.itemID) {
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
    if (view === 'detail') void backToList()
    // Root page: mode 1 = system exit-confirmation dialog (QA requirement).
    else void bridge?.shutDownPageContainer(1)
  } else if (type === OsEventTypeList.CLICK_EVENT && view === 'detail') {
    void actOnCurrent('Mark read', markRead)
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
  const saved = await bridge.getLocalStorage(KEY_STORAGE).catch(() => '')
  if (saved) {
    setReplyKey(saved)
    ;($('key') as HTMLInputElement).placeholder = 'Key saved — enter to replace'
  }
}

function wirePhoneUi(): void {
  $('save-key').addEventListener('click', () => {
    const input = $('key') as HTMLInputElement
    const key = input.value.trim()
    if (!key) return
    setReplyKey(key)
    input.value = ''
    void bridge?.setLocalStorage(KEY_STORAGE, key)
    setStatus('Reply key saved on this phone')
    void refresh('key saved')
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
