// Client for Ames's existing Slack companion server (same backend as
// the Meta and RayNeo glasses apps — see ~/workspace/slack-glasses-webapp).
// The reply key is entered once on the phone page and stored via the
// Even bridge local storage; it is never bundled in code.
//
// Key transport, shaped by what the live server's CORS allows today:
// - Inbox GET sends X-Reply-Key (reads are key-gated once the staged
//   server lock is pushed). The pre-lock live server doesn't answer
//   that preflight, so a network/CORS failure retries once without
//   the header; a 401 is NOT retried (that means the key is wrong).
// - POSTs carry the key in the JSON body only (the endpoints' existing
//   contract). Sending it as a header too would fail preflight: the
//   live POST handlers allow only Content-Type.

import type { DayResponse } from './day'
import { REPLY_MAX_CHARS, replyErrorMessage, type RequestsResponse, type TeamworkRequest } from './requests'

export const BACKEND = 'https://slack-glasses-server.onrender.com'

export interface SlackMessage {
  id: string
  kind: 'mention' | 'dm' | 'channel'
  channel: string
  author: string
  text: string
  time: string
  channelId?: string
  ts?: string
  unread?: boolean
}

export interface InboxResponse {
  live: boolean
  messages: SlackMessage[]
  error?: string
}

let replyKey = ''

export function setReplyKey(key: string): void {
  replyKey = key.trim()
}

export function hasReplyKey(): boolean {
  return replyKey.length > 0
}

export async function fetchInbox(): Promise<InboxResponse> {
  let res: Response
  try {
    res = await fetch(`${BACKEND}/api/slack/inbox`, {
      headers: { accept: 'application/json', 'x-reply-key': replyKey },
    })
  } catch {
    // Pre-lock server: the X-Reply-Key preflight isn't answered, so
    // the browser blocks the request outright. Retry headerless —
    // once the lock is pushed the header request succeeds and this
    // path is never taken.
    res = await fetch(`${BACKEND}/api/slack/inbox`, {
      headers: { accept: 'application/json' },
    })
  }
  if (res.status === 401 || res.status === 503) {
    throw new Error('KEY NEEDED: enter your reply key on the phone page')
  }
  if (!res.ok) throw new Error(`inbox HTTP ${res.status}`)
  return (await res.json()) as InboxResponse
}

// "My day" hours and calendar. The server may be waking from sleep, so
// the first call can take up to a minute. The app shows cached data
// while it waits, and this call gives up after 15 seconds.
const DAY_TIMEOUT_MS = 15000

// 'notConfigured': no reply key, or the server answered 401, 503 or 404.
// 'offline': the request failed, timed out, or returned another error.
export class DayError extends Error {
  kind: 'notConfigured' | 'offline'
  constructor(kind: 'notConfigured' | 'offline', message: string) {
    super(message)
    this.kind = kind
  }
}

export function mockDayRequested(): boolean {
  if (import.meta.env.VITE_DAY_MOCK === '1') return true
  try {
    return window.location.search.includes('mock=day')
  } catch {
    return false
  }
}

export async function fetchDay(): Promise<DayResponse> {
  if (mockDayRequested()) {
    const { MOCK_DAY } = await import('./dayMock')
    return structuredClone(MOCK_DAY)
  }
  if (!replyKey) throw new DayError('notConfigured', 'Not set up: enter reply key on phone')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DAY_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${BACKEND}/api/day`, {
      headers: { accept: 'application/json', 'x-reply-key': replyKey },
      signal: controller.signal,
    })
  } catch {
    throw new DayError('offline', 'Day: server unreachable or too slow')
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 401 || res.status === 503 || res.status === 404) {
    throw new DayError('notConfigured', `Not set up: server answered ${res.status}`)
  }
  if (!res.ok) throw new DayError('offline', `Day: HTTP ${res.status}`)
  try {
    return (await res.json()) as DayResponse
  } catch {
    throw new DayError('offline', 'Day: unreadable response')
  }
}

async function post(path: string, body: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${BACKEND}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, key: replyKey }),
  })
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`)
  }
}

export function replyTo(msg: SlackMessage, text: string): Promise<void> {
  if (!msg.channelId) return Promise.reject(new Error('no channel id'))
  // Mentions and watched-channel posts get a threaded reply; DMs plain.
  const thread = msg.kind !== 'dm' && msg.ts ? { thread_ts: msg.ts } : {}
  return post('/api/slack/reply', { channel: msg.channelId, text, ...thread })
}

export function markRead(msg: SlackMessage): Promise<void> {
  if (!msg.channelId || !msg.ts) return Promise.reject(new Error('no channel/ts'))
  return post('/api/slack/mark-read', { channel: msg.channelId, ts: msg.ts })
}

export function dismiss(msg: SlackMessage): Promise<void> {
  return post('/api/slack/dismiss', { ids: [msg.id] })
}

// Voice reply: the G2 mic gives raw 16 kHz s16le mono PCM; wrap it
// as WAV and send base64 JSON to the companion server, which forwards
// to a speech-to-text provider (key lives in Render env, never here).
// Until that endpoint is deployed/configured the server 404s/503s and
// we surface a plain "not configured yet" instead of a raw error.
export function pcmToWavBase64(chunks: Uint8Array[], sampleRate = 16000): string {
  const pcmLength = chunks.reduce((n, c) => n + c.length, 0)
  const wav = new Uint8Array(44 + pcmLength)
  const view = new DataView(wav.buffer)
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) wav[off + i] = s.charCodeAt(i)
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + pcmLength, true)
  writeStr(8, 'WAVEfmt ')
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeStr(36, 'data')
  view.setUint32(40, pcmLength, true)
  let off = 44
  for (const chunk of chunks) {
    wav.set(chunk, off)
    off += chunk.length
  }
  let binary = ''
  for (let i = 0; i < wav.length; i += 0x8000) {
    binary += String.fromCharCode(...wav.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export async function transcribe(wavBase64: string): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${BACKEND}/api/transcribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: replyKey, audio: wavBase64, format: 'wav', sampleRate: 16000 }),
    })
  } catch {
    throw new Error('voice: server unreachable (waking up?) — try again')
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; text?: string; error?: string }
  if (res.status === 404 || res.status === 503) {
    throw new Error('Voice not configured yet — server transcription endpoint pending')
  }
  if (res.status === 401) throw new Error('Voice: bad reply key — re-enter it on the phone page')
  if (!res.ok || data.ok === false) throw new Error(data.error || `transcribe HTTP ${res.status}`)
  const text = (data.text || '').trim()
  if (!text) throw new Error('Voice: nothing heard — try again closer to the mic')
  return text
}

// Teamwork requests: comments that wait for your answer. Same key, same
// timeout, and same two error kinds as the hours call. The 404 and 503
// answers mean the server route is not set up yet.
export class RequestsError extends DayError {}

export async function fetchTeamworkRequests(): Promise<RequestsResponse> {
  if (mockDayRequested()) {
    const { MOCK_REQUESTS } = await import('./requestsMock')
    return structuredClone(MOCK_REQUESTS)
  }
  if (!replyKey) throw new RequestsError('notConfigured', 'Not set up: enter reply key on phone')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DAY_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${BACKEND}/api/teamwork/requests`, {
      headers: { accept: 'application/json', 'x-reply-key': replyKey },
      signal: controller.signal,
    })
  } catch {
    throw new RequestsError('offline', 'Requests: server unreachable or too slow')
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 401 || res.status === 503 || res.status === 404) {
    throw new RequestsError('notConfigured', `Not set up: server answered ${res.status}`)
  }
  if (!res.ok) throw new RequestsError('offline', `Requests: HTTP ${res.status}`)
  let body: unknown
  try {
    body = await res.json()
  } catch {
    throw new RequestsError('offline', 'Requests: unreadable response')
  }
  const failure = body as { ok?: unknown; error?: unknown } | null
  if (failure && failure.ok === false) {
    throw new RequestsError('offline', `Requests: ${typeof failure.error === 'string' ? failure.error : 'server error'}`)
  }
  return body as RequestsResponse
}

// Reply to a Teamwork request. The server posts the text as a comment in
// the task, under your name. The key goes in the body, like the Slack
// reply and the transcription. A failure carries the HTTP status. Status 0
// means that the server did not answer. The message is plain text that
// the glasses can show.
export class TeamworkReplyError extends Error {
  status: number
  constructor(status: number, message: string = replyErrorMessage(status)) {
    super(message)
    this.status = status
  }
}

export interface TeamworkReplyResult {
  postedAt: string
  // True when the mock switch is on and the server was not called.
  mock: boolean
}

// Waking the server can take a while. A reply that takes longer than this
// counts as failed, and the app says to check Teamwork first.
const REPLY_TIMEOUT_MS = 45000

export async function postTeamworkReply(
  item: Pick<TeamworkRequest, 'id' | 'taskId'>,
  text: string,
): Promise<TeamworkReplyResult> {
  // In mock mode the app never calls the server.
  if (mockDayRequested()) return { postedAt: new Date().toISOString(), mock: true }
  if (!replyKey) throw new TeamworkReplyError(0, 'Enter reply key on phone first')
  const body = text.trim()
  if (body.length < 1 || body.length > REPLY_MAX_CHARS || !/^\d+$/.test(item.taskId) || !/^\d+$/.test(item.id)) {
    throw new TeamworkReplyError(400)
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REPLY_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${BACKEND}/api/teamwork/reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: replyKey, taskId: item.taskId, commentId: item.id, text: body }),
      signal: controller.signal,
    })
  } catch {
    throw new TeamworkReplyError(0)
  } finally {
    clearTimeout(timer)
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; postedAt?: string; error?: string }
  if (!res.ok) throw new TeamworkReplyError(res.status)
  if (data.ok === false) throw new TeamworkReplyError(res.status, data.error || 'Reply not accepted')
  return { postedAt: typeof data.postedAt === 'string' ? data.postedAt : new Date().toISOString(), mock: false }
}
