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
