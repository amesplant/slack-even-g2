# Fueled Day for Even Realities G2

Scaffolded 2026-12-20. Same Render backend as the Meta/RayNeo glasses
apps (`slack-glasses-server.onrender.com`); no new Slack install,
scopes, or approval. The reply key is entered once on the phone page
and stored via Even bridge local storage — never in code.

**Status: typechecks, builds, and packages into `slack-inbox.ehpk`
(39 KB) on Linux. First hardware run 2026-12-21 (Prototype-mode QR
sideload from Ames's Windows laptop): inbox loads, 30 messages render.
Fixes from that test are in code, not yet pushed/retested — see below.**


## What it does

- **Voice-only replies** (v0.3.1): the message menu no longer has the
  scripted replies "On it" and "Thanks!". You reply with Reply by voice.
- **Teamwork requests** (v0.4.0): a list of Teamwork comments that wait
  for your answer, with a detail page. Since v0.5.0 you can answer a
  request by voice. See the Teamwork requests section below.
- **My day** (v0.3.0): the app opens on a dashboard of weekly hours per
  project. See the My day section below.
- **Glasses list page**: header (counts by kind) + native list of
  mentions/DMs/watched-channel posts. The list shows only the last 24
  hours (v0.4.1). A message with no date stays. Swipe temple/ring to move
  focus, press to open, double-press for the system exit dialog.
- **Detail page**: full message in a scrolling text container.
  Press = mark read + back; double-press = back and clear (v0.3.2:
  the message is dismissed, like the Dismiss item); contextual menu
  (tap, then long-press) = Dismiss, Mark read, Reply by voice, Refresh,
  Back (clears), My day. "My day" keeps the message. Replies use voice only. The app has no
  scripted quick replies.
- **Tidy message text** (v0.5.1): the glasses show cleaned text. The
  cleanup lives in `src/slackText.ts` and changes only what you see.
  The stored message and any reply stay the same. It removes divider
  lines, extra blank lines, emoji, and `:shortcodes:`. It unwraps
  `*bold*`, `_italic_`, `~strike~`, and backticks. It turns Slack
  tokens into plain text, so `<@U1|sam>` is `@sam` and
  `<https://example.com/a|Docs>` is `Docs`. Each list line reads
  `#channel · Sender: preview`, for example
  `#credit-karma · Keith: a few Sprint 50 updates…`. A direct message
  shows `DM` in place of the channel. The preview drops a leading
  greeting such as `Hey Team,`. The line is cut to 63 bytes. The detail
  page starts with `#channel · Sender full name · time`, then a blank
  line, then the cleaned message.
- **Directions on their own lines** (v0.5.2): every text page that shows
  button directions ends with a rule line, then one direction on each
  line. Before, the directions shared one line and a ` · ` separated
  them. The Slack message page now ends like this:

  ```
  the message
  --------------------------------
  Press: mark read
  Double-press: back and clear
  Menu: voice reply / dismiss
  ```

  The rule is 32 plain hyphens. The constant `HR_LINE` in
  `src/directions.ts` holds it. The same file has a second style, 32
  box-drawing characters. Change `HR_STYLE` to `'box'` to use it. The
  box style is untested on the glasses, because the font may lack the
  character. Only the message, the comment, or the transcript is cut when
  a page is too long. The rule and the directions always stay whole. No
  blank line sits before the rule. Today's plan and Needs reply keep a
  status line, such as `Updated 6:47a`, on its own line above the rule.
  The Teamwork request page and the project page show no update time, to
  leave room for the body. The pages that use the layout are the Slack message, the
  recording page, the send confirm page, the Teamwork request detail, the
  Teamwork confirm page, project detail, today's plan, and meetings to
  reply to. The native list pages show no directions and did not change.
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
  shows "Voice not configured yet" on the phone status line and at the
  top of the message on the glasses. Note the server deploy is bundled with the staged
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

## My day

The app now opens on My day. It shows how many hours you logged this
week against the hours planned for each project. The Slack inbox is one
menu choice away.

**The dashboard.** The top line shows the date on the left, for example
`MON 21 DEC`, and `Week 1.3 / 31.9h` on the right. A native list shows
one row per project. Each row has the name, hours logged and planned,
an 8-cell bar, and the hours left, for example
`BAMPFA 0/16 □□□□□□□□ 16 left`. Overhead and investment rows use the
same format. Every screen shows hours with one decimal at most. Half
rounds up. A whole number has no `.0`, so 16 shows as `16` and 7.4 stays
`7.4`. A planned row adds the word `planned` when the line has
room. A project with no hours yet shows `--`. A row with no target and no
logged hours is hidden. A row with logged hours above 0 stays. The bottom line shows
`Today 1.3h · 7.7h to go` on the left and `Updated 6:47a` on the right.

**Gestures.**

1. Swipe moves the highlight. The firmware handles scrolling.
2. Press opens the project detail for the highlighted row.
3. Tap, then long-press, opens the flyout menu.
4. Double-press opens the system exit dialog, as it does on the inbox list.

On a project page, press refreshes the hours and double-press goes back.
The page lists Monday to Friday always. It lists Saturday and Sunday only
when that day has logged hours above 0. A leave day shows `leave`.

**The flyout menu.** The items are `Refresh hours now`, `Today's plan`,
`Needs reply (N)`, `Project detail`, `Inbox · Slack`,
`Requests · Teamwork (N)`, `Email (soon)`, and `Close menu`.
`Needs reply (N)` appears only when N is above 0, so the menu has 7 or 8
items. The firmware allows 10, and each name may use 32 bytes.
`Requests · Teamwork` shows its count once the first load has answered.
`Email (soon)` shows `Coming soon` for three seconds and does nothing
else. `Refresh hours now` also reloads the Teamwork requests.
The inbox menu has a new `My day` item that returns here.

**Meetings that need a reply.** When N is above 0, the top line adds
`· N meetings`, for example `MON 21 DEC · 2 meetings`. The count shows
without opening the menu. Version 0.4.0 changed the words `N to reply`
to `N meetings`. The meaning is the same: meetings with no answer.
When Teamwork requests also wait, the top line adds `· 3 Teamwork`.
Both parts together are too wide for the 288 px left container. So the
line changes to the short forms `MON 21 DEC · 2 mtg · 3 TW`. The line
is limited to 26 characters (`HEADER_LEFT_MAX_CHARS` in `src/day.ts`).
If it is still too long, the spaces around the dots go. The limit is an
estimate. Check it on the glasses. `Needs reply (N)` opens a text page with one
line per meeting, such as `Tue 22 13:00 CZI kickoff`, and the note
`Reply in Google Calendar`. `Today's plan` marks an unanswered invite
with `?` and a maybe with `~`. On a working day it also shows a bar
under the hours left, for example `Today 1.3/9 ■□□□□□□□`. The planned
hours are the hours logged today plus the hours left. A day off or a
missing value shows no bar. The app never sends a reply to Google.

**When the app fetches hours.** The app asks the server for hours at
launch, on `Refresh hours now`, and on a press in a detail page. Launch
and `Refresh hours now` also load the Teamwork requests, in parallel. If
one call fails, the other still finishes. It does
not poll. The inbox keeps its own 60 second poll, and the two do not
share a loop. The last answer is cached under `dayCache` in bridge
storage, so the dashboard draws at once and updates when fresh data
arrives. While the request runs, the footer shows `Updating… 6:47a`.
If the request fails, the cached numbers stay and the footer says
`Offline`. If the server answers 401, 503, or 404, the footer says
`Not set up`. With no cache and no network, the page reads
`No data yet. Press to retry.` The first call can take up to a minute
on a sleeping free host, and the app gives up after 15 seconds.

**Warnings.** The footer adds `(old)` to the update time when the
response is stale or a warning says the hours are older. The first
warning gets its own footer line when the list has 6 rows or fewer.
With more rows, the footer ends with `!` instead.

**Server contract.** `GET /api/day` with the header `X-Reply-Key`. The
types live in `src/day.ts` under `DayResponse`. These fields are
optional extras that the first server may not send yet:
`leaveDates` (a list of `YYYY-MM-DD` dates) or `leave: true` on a daily
entry, which makes the project page show `leave` for that day. The
fields `needsReply`, `needsReplyCount`, and `rsvp` on each event drive
the reply notice. A missing field counts as zero or empty.

**Try it without the server.** Mock mode returns the sample week in
`src/dayMock.ts`. It has six rows, and the dashboard hides one of them, a leave day on 25 December, five
events, and two meetings that need a reply. It also returns three
Teamwork requests from `src/requestsMock.ts`. Use either switch:

```bash
VITE_DAY_MOCK=1 npm run dev                       # env switch
# or add ?mock=day to the page URL:
node node_modules/@evenrealities/evenhub-simulator/bin/index.js \
  "http://localhost:5173/?mock=day" --automation-port 9898
```

In a plain desktop browser, the phone page shows a text copy of the
dashboard. The simulator needs a display. On Windows it opens a window,
and `curl http://127.0.0.1:9898/api/screenshot/glasses -o shot.png`
saves what the glasses show. The `?mock=day` switch works in every build, including a packed one.
Do not set `VITE_DAY_MOCK` when you build a package.

**Tests.** Run `npm test`. It checks the pure helpers in `src/day.ts`
and `src/requests.ts` with Node's built-in test runner, so it adds no
dependency. It needs Node 22.18 or newer. The checks cover byte limits
with multi-byte characters, rounding, missing hours, leave days, the
plan and reply pages, the menu name limit, the request lines and
detail page, and the header text.

**Progress bar style.** The bar is `■■■□□□□□`. Filled cells use `■`,
empty cells use `□`, and the bar is 8 cells wide. The dashboard rows and
`Today's plan` both use it. You picked this style on your glasses on
2026-12-21. Each glyph takes 3 bytes, and a list item may hold 63 bytes.
So the bar has 8 cells, not 10. When a row is too long, the label shrinks
first, but never below 6 characters. After that, the row drops the
`left` or `over` text.

To change the style, change one value. `BAR_STYLE` in `src/day.ts`
takes any name in the `BAR_STYLES` table next to it. The table also
holds `'block'`, `'parallelogram'`, `'tall'`, `'block-shade'`,
`'dark-shade'`, and `'block-outline'`. Set `BAR_STYLE` to `'ascii'` if a
font lacks the glyphs. That style draws `[###.......]` with 10 cells and
works in any font.

## Teamwork requests

The app shows the Teamwork comments that wait for your answer. A
request is a comment from the last 7 days that mentions you and has no
later reply from you. A comment that only copies you (a cc mention) is
hidden. The server applies this rule. The app shows what the server
sends. You can reply to a request by voice (see "Reply to a Teamwork
request" below). The app cannot mark a request done. It covers Teamwork
project comments. It does not cover Teamwork Chat or Teamwork Desk.

**What you see.** The list opens from `Requests · Teamwork (N)` in the
flyout menu. The title line reads `TEAMWORK · 3 to answer`. The number
is the total that the server counts. When the server counts more than
the 15 it sends, the title reads `TEAMWORK · 22 to answer (showing 15)`.
Each item reads `Project: Title · Name · 5d`. The age is `today`,
`1d`, `2d`, and so on. The line never passes 63 bytes. A long title
shrinks first, then the project name. The oldest request is first. With
no requests, the list reads `Nothing waiting on you.`

**The detail page.** Press on an item opens its page. The head has two
lines. The first line is the project and the task title, for example
`Credit Karma · Table scroll on phones`. The second line is the sender
and the date, for example `Haley · Dec 16`. Each head line is cut at 40
characters. The comment follows, wrapped at about 40 characters. A long
comment is cut with `…`. Below the comment come a rule line and three
directions on their own lines: `Press: refresh`, `Tap, hold: menu`, and
`Double-press: back`. The footer is four lines, so a screen of about nine
lines keeps three for the comment. The page shows no update time. A
notice, such as `Posted to Teamwork`, or an error note is the top line.
The cut never touches the rule or the directions. Tap, then long-press, opens a menu with two items: `Reply by voice` and
`Back to list`. The page never passes 900 characters.

**Gestures.**

1. Swipe moves the highlight in the list.
2. Press opens the highlighted request.
3. On the detail page, press reloads the list.
4. Double-press on the detail page goes back to the list.
5. Double-press on the list goes back to the dashboard.
6. Tap, then long-press, on the detail page opens the menu.

**Loading.** The app loads the requests at launch and on
`Refresh hours now`, together with the hours. It does not poll. The last
good answer is cached under `requestsCache`, so the list draws at once.
The footer of the list shows `Updating…`, `Updated 6:47a`, `Offline`, or
`Not set up`, the same words as the dashboard. A server answer of 401,
404, or 503 counts as not set up. With no cache and no answer, the page
reads `No data yet. Press to retry.`

**Server contract.** `GET /api/teamwork/requests` with the header
`X-Reply-Key`. A 200 answer has `ok`, `fetchedAt`, `windowDays`, `count`,
`items`, and `warnings`. Each item has `id`, `taskId`, `project`, `task`,
`from`, `at`, `ageDays`, `text` (plain text, 700 characters at most), and
`url`. The items are sorted oldest first, 15 at most. The types live in
`src/requests.ts`. The app cuts any text over 700 characters. The `url`
field is not shown yet.

**Not verified on hardware.** How many list rows are visible at once, and
how the list scrolls with 8 or more rows. Whether the list reports the highlighted row before a press,
which `Project detail` in the menu needs. Whether the 8-item flyout
shows all items. The simulator showed 5 at a time.

### Reply to a Teamwork request

You can answer a request with your voice. The reply posts as a comment in
the Teamwork task, under your name. Nothing posts before you confirm it.

**The flow.**

1. Open a request. Tap, then long-press, and choose `Reply by voice`.
2. Speak. Press to stop. The page reads `Transcribing…`.
3. Read the confirm page. It has this form:

   ```
   Reply to Haley on "Table scroll on phones":

   Let's stack the columns on phones. I will update the task today.
   --------------------------------
   Press: post
   Double-press: cancel
   ```

4. Press to post. Double-press to cancel. A cancel posts nothing and
   returns to the request.

The recording and the transcription are the same as for a Slack reply.
The page shows the first name of the sender and at most 30 characters of
the task title. The page never passes 900 characters. The glasses can
show only part of a long text. When the transcript is longer than 600
characters, the page shows the first 600 and then `… (N more characters)`.
The rule and the two directions always stay whole. The app still sends the
whole text. The server accepts 1 to 2000
characters, and a recording lasts 30 seconds at most.

**After the reply posts.** The app shows `Posted to Teamwork` in the
status line and in the footer of the list. It removes the request from the
list and from the `requestsCache` cache. The count goes down in the list
title, in the dashboard header, and in the flyout. Then the app goes back
to the list.

**When the reply fails.** The detail page shows one plain line at the top.
The request stays in the list. After a 403 or a 409, the app also loads
the list again, in the background.

| Server answer | Line on the page |
| --- | --- |
| no reply key | `Enter reply key on phone first` |
| 400 | `Reply not accepted: empty or over 2000 characters` |
| 401 | `Reply key is wrong. Enter it again on the phone` |
| 403 | `Not a current request any more` |
| 409 (same reply in 2 minutes) | `Already sent` |
| 429 (more than 10 an hour) | `Too many replies this hour, wait` |
| 502 | `Teamwork failed` |
| 503 or 404 | `Voice not set up` |
| no answer in 45 seconds | `Server unreachable or too slow. Check Teamwork before you try again` |

**Server contract.** `POST /api/teamwork/reply` with a JSON body
`{ key, taskId, commentId, text }`. The key goes in the body, like the Slack
reply. `taskId` and `commentId` are digit strings. They come from the
`taskId` and `id` of the request. A 200 answer is `{ ok: true, postedAt }`.
An error answer is `{ ok: false, error }`. The function is
`postTeamworkReply` in `src/api.ts`. The error text for each status is in
`replyErrorMessage` in `src/requests.ts`.

**Try it without the server.** Mock mode (`?mock=day` or
`VITE_DAY_MOCK=1`) never calls the server for a reply. It needs no reply
key. The simulator has no spoken audio, so the flow uses a fixed
two-sentence text in place of a recording. The page then shows `Posted
(mock)`, and the app removes the request from the list. The data comes
back on the next refresh.

**Not verified on hardware.** The whole reply flow on the glasses, and the
server route. The checks in `scripts/teamworkReply.check.ts` cover the page
text, the error lines, and the removal from the list. They run with mocks only.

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
npm run check          # type check
npm test               # My day helper checks (Node 22.18+)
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
