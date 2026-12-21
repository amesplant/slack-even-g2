# Slack Inbox for Even Realities G2

Scaffolded 2026-12-20. Same Render backend as the Meta/RayNeo glasses
apps (`slack-glasses-server.onrender.com`); no new Slack install,
scopes, or approval. The reply key is entered once on the phone page
and stored via Even bridge local storage — never in code.

**Status: typechecks, builds, and packages into `slack-inbox.ehpk`
(39 KB) on Linux. First hardware run 2026-12-21 (Prototype-mode QR
sideload from Ames's Windows laptop): inbox loads, 30 messages render.
Fixes from that test are in code, not yet pushed/retested — see below.**


## What it does

- **Glasses list page**: header (counts by kind) + native list of
  mentions/DMs/watched-channel posts. Swipe temple/ring to move
  focus, press to open, double-press for the system exit dialog.
- **Detail page**: full message in a scrolling text container.
  Press = mark read + back; double-press = back; contextual menu
  (tap, then long-press) = Dismiss, Mark read, quick replies
  ("On it" / "Thanks!"), Refresh, Back.
- **Phone page** (`index.html` in the Even app WebView): reply-key
  entry, refresh, and typed reply to the message open on the glasses.
- Polls the inbox every 60s; retries after 15s on failure (Render
  cold start). Inbox GET sends `X-Reply-Key` (ready for the staged
  server read-lock) with a headerless retry if the pre-lock server
  blocks the preflight; POSTs carry the key in the body only, since
  the live POST handlers' CORS allows only `Content-Type`. Verified
  against the live server's preflight responses 2026-12-20 — without
  this, first sideload would have failed to load the inbox and to
  reply/dismiss.
- **Voice reply** (built 2026-12-21, v0.2.0): menu "Reply by
  voice" records glasses-mic PCM (`g2-microphone` permission,
  `audioControl`/`audioEvent`, 16 kHz s16le, 30s cap), wraps it as
  WAV, and POSTs base64 to the companion server's `/api/transcribe`
  (reply-key gated; STT provider key in Render env only). The
  transcript shows on the glasses — press sends it as a reply,
  double-press cancels; nothing sends unconfirmed. Until the server
  endpoint is deployed and `STT_API_KEY` is set in Render, the app
  degrades gracefully with "Voice not configured yet" on the phone
  status line. Note the server deploy is bundled with the staged
  v22 inbox lock (same `server.js`), so both go live together when
  Ames approves that push.
- **2026-12-21 hardware fixes**: (1) single press in detail did
  nothing — press on a text container arrives as `textEvent`, not
  `sysEvent` (double/long-press are sysEvents, which is why they
  worked); handler now covers both, debounced. (2) Menu mark-read/
  dismiss didn't clear the message — removal waited on the server
  POST and refresh resurrected it (Slack search returns mentions
  after mark-read; server dismiss set is in-memory). Now removal is
  optimistic + persisted locally (`removedIds` in bridge storage),
  server sync is best-effort, and failures / missing reply key are
  surfaced on the phone status line and list header.

## Platform facts (verified 2026-12-20)

Sources: hub.evenrealities.com docs (Quickstart, Your First App,
Display & UI, Device APIs, Networking, Packaging — updated
2026-11-20…28), npm `@evenrealities/even_hub_sdk@0.0.16`,
`evenhub-cli@0.3.1`, `evenhub-simulator@0.9.5` (README + types).

- Apps are Vite + TypeScript web apps in the Even app WebView;
  `waitForEvenAppBridge()` then native containers on a **576×288**
  monochrome-green canvas (16 greyscale levels; text brightness 0–4).
- Containers: text (≤1000 chars create/rebuild, 2000 upgrade),
  list (≤20 items, ≤63 bytes/item), image, contextual menu (≤10).
  Exactly one `isEventCapture: 1` per page. No font/size control.
- Input: temple + R1 ring press / double-press / swipe / long-press
  (+release), source-tagged. List swipes move focus in firmware;
  selection arrives as `listEvent`; text taps as `sysEvent`.
- Network: plain `fetch` from the WebView, gated by `app.json`
  `network` permission **whitelist** (full origins, no wildcards)
  AND normal CORS. Live server returns `Access-Control-Allow-
  Origin: *` but (pre-v22) does not answer an `X-Reply-Key`
  preflight on the inbox, and POST preflights allow only
  `Content-Type` — the client is shaped around both (see above);
  the staged server adds `X-Reply-Key` to all preflights.
- Storage: bridge `setLocalStorage`/`getLocalStorage`.
- Mic: glasses/phone PCM via `audioControl` + `audioEvent`;
  permissions `g2-microphone` / `phone-microphone`.
- Simulator: native binary per platform incl. **Linux x64/arm64**;
  automation HTTP API (screenshot/input/console) for CI. On this VM
  it needs `libwebkit2gtk-4.1-0` installed.
- Packaging: `evenhub pack app.json dist -o app.ehpk` → `.ehpk`;
  `min_app_version` derived from SDK (0.0.16 → Even app ≥ 2.2.10).
  Name ≤20 chars, package_id lowercase reverse-domain, no hyphens.
- Testing vs publishing: Developer Mode = sign in at
  hub.evenrealities.com/login with the phone-app account, restart
  the app, Even Hub tab gains **Scan QR**. QR sideload points the
  phone at your LAN dev server (hot reload works). Publishing goes
  through the portal/`evenhub upload` with manual QA review
  (e.g. root-page exit must use `shutDownPageContainer(1)`).

## Build / test / sideload

```bash
npm install
npm run dev            # Vite on :5173, host 0.0.0.0
npm run sim            # simulator (needs the global install or the
                       # platform binary in node_modules/@evenrealities/)
npm run build          # tsc + vite build -> dist/
npm run pack           # -> slack-inbox.ehpk
```

On hardware (Ames, one step at a time):

1. Pair G2 in the Even Realities app, update firmware, update the
   app itself to ≥ 2.2.10.
2. Sign in at hub.evenrealities.com/login (same account), force-quit
   and reopen the phone app — Even Hub tab should show Scan QR.
3. On the PC: clone/copy this folder, `npm install`, `npm run dev`,
   then `npx evenhub qr --url "http://<PC-LAN-IP>:5173"` and scan
   with the phone (same Wi-Fi; firewall/AP-isolation is the usual
   failure).
4. Enter the reply key once on the phone page; inbox should render
   on the glasses (allow 30–60s for Render cold start).

## Assumed / open questions

- List row height / how many of the 20 items are visible at once —
  tune header/list split after first simulator/hardware look.
- Whether the contextual menu gesture (tap then long-press) feels
  reliable enough for Dismiss, or Dismiss should move to long-press.
- Phone-page reply flow: does opening the app from the glasses menu
  surface the WebView page for typing, or only from the app menu?
- `waitForEvenAppBridge` behavior if launched with glasses
  disconnected (3s phone-only fallback is our guess).
- Widgets/notifications: Even Hub supports a glanceable widget +
  backend-driven notifications — possible future unread-count card
  and real channel alerts; not scaffolded.
