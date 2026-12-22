// Checks for the text cleanup in src/slackText.ts. No test library needed.
// Run: npm test   (Node 22.18 or newer runs .ts files directly)

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { byteLength, MAX_ITEM_BYTES } from '../src/day.ts'
import {
  channelLabel,
  detailHeader,
  listLine,
  previewText,
  senderFirstName,
  tidyText,
} from '../src/slackText.ts'

test('removes divider lines of every kind', () => {
  assert.equal(tidyText('Top\n---------------\nBottom'), 'Top\nBottom')
  assert.equal(tidyText('Top\n=====\n___\n***\n~~~\n###\n─────\nBottom'), 'Top\nBottom')
  assert.equal(tidyText('Top\n - - - \nBottom'), 'Top\nBottom')
})

test('keeps a short dash run and a list marker', () => {
  assert.equal(tidyText('a -- b'), 'a -- b')
  assert.equal(tidyText('- one\n- two'), '- one\n- two')
})

test('collapses runs of blank lines to one blank line', () => {
  assert.equal(tidyText('one\n\n\n\n\ntwo'), 'one\n\ntwo')
  assert.equal(tidyText('one\n\n---\n\ntwo'), 'one\n\ntwo')
})

test('trims trailing spaces, doubled spaces, and the whole text', () => {
  assert.equal(tidyText('  one   two  \nthree \t \n'), 'one two\nthree')
})

test('keeps the bullet marker and turns a star bullet into a bullet', () => {
  assert.equal(tidyText('• first  item\n* second   item'), '• first item\n• second item')
})

test('removes shortcodes', () => {
  assert.equal(tidyText('hey :wave: there'), 'hey there')
  assert.equal(tidyText('file :squidward::squidward:'), 'file')
  assert.equal(tidyText('hi :wave-blob: all'), 'hi all')
})

test('keeps clock times and colons in words', () => {
  assert.equal(tidyText('at 10:30:45 sharp'), 'at 10:30:45 sharp')
  assert.equal(tidyText('Note:this:that'), 'Note:this:that')
})

test('removes real emoji and keeps plain symbols', () => {
  assert.equal(tidyText('Done 🎉 thanks 👍🏽 ❤️'), 'Done thanks')
  assert.equal(tidyText('Family 👨‍👩‍👧 trip'), 'Family trip')
  assert.equal(tidyText('© 2026 • ™ costs $5 (ok) — yes!'), '© 2026 • ™ costs $5 (ok) — yes!')
})

test('turns a user token into @name, or drops it without a name', () => {
  assert.equal(tidyText('ask <@U1|sam> now'), 'ask @sam now')
  assert.equal(tidyText('ask <@U123> now'), 'ask now')
})

test('turns a channel token into #name', () => {
  assert.equal(tidyText('see <#C1|general> please'), 'see #general please')
})

test('turns a link with a label into the label', () => {
  assert.equal(tidyText('read <https://example.com/a/b|Docs> first'), 'read Docs first')
})

test('turns a bare link into the host and a short path', () => {
  assert.equal(tidyText('read <https://example.com/page>'), 'read example.com/page')
  assert.equal(tidyText('<https://www.example.com/a/b/?x=1#top>'), 'example.com/a/b')
  assert.equal(tidyText('<mailto:sam@example.com>'), 'sam@example.com')
})

test('cuts a long link at 40 characters with an ellipsis', () => {
  const out = tidyText('<https://example.com/a/very/long/path/that/keeps/going/and/going/on>')
  assert.equal(out.length, 40)
  assert.ok(out.endsWith('…'))
  assert.ok(out.startsWith('example.com/a/very/long/path'))
})

test('turns broadcast tokens into @channel, @here, and @everyone', () => {
  assert.equal(tidyText('<!channel> and <!here> and <!everyone>'), '@channel and @here and @everyone')
  assert.equal(tidyText('<!subteam^S1|@design>'), '@design')
})

test('decodes the HTML entities Slack sends', () => {
  assert.equal(tidyText('R&amp;D &lt;3 &gt; &quot;x&quot; it&#39;s'), 'R&D <3 > "x" it\'s')
})

test('decodes an entity only once', () => {
  assert.equal(tidyText('&amp;lt;'), '&lt;')
})

test('keeps snake_case, 2*3, a_b_c, and paths', () => {
  assert.equal(tidyText('use snake_case here'), 'use snake_case here')
  assert.equal(tidyText('2*3 = 6 and a * b'), '2*3 = 6 and a * b')
  assert.equal(tidyText('a_b_c and __init__'), 'a_b_c and __init__')
  assert.equal(tidyText('open src/_next/app_main.ts'), 'open src/_next/app_main.ts')
  assert.equal(tidyText('about ~5 to ~10 items'), 'about ~5 to ~10 items')
})

test('unwraps bold, italic, and strike markers', () => {
  assert.equal(tidyText('a *bold* word'), 'a bold word')
  assert.equal(tidyText('an _italic phrase_ here'), 'an italic phrase here')
  assert.equal(tidyText('a ~gone~ word'), 'a gone word')
  assert.equal(tidyText('**bold** and *_both_*'), 'bold and both')
  assert.equal(tidyText('*Title*\nbody'), 'Title\nbody')
})

test('removes backticks and code fences and keeps the code', () => {
  assert.equal(tidyText('run `npm test` now'), 'run npm test now')
  assert.equal(tidyText('see:\n```\nconst a = 1\n```\ndone'), 'see:\n\nconst a = 1\n\ndone')
  assert.equal(tidyText('```inline code```'), 'inline code')
})

test('returns the original text when cleaning removes everything', () => {
  assert.equal(tidyText(':wave:'), ':wave:')
  assert.equal(tidyText('  :+1:  '), ':+1:')
})

test('returns an empty string for a message with no words and only markup', () => {
  assert.equal(tidyText('---------'), '')
  assert.equal(tidyText(''), '')
  assert.equal(tidyText('   \n  '), '')
})

test('tidyText is idempotent', () => {
  const samples = [
    'Hey Team, :wave:\n\n---------------\n\n\n*Update* for <@U1|sam> in <#C1|dev>: <https://example.com/a|Docs> &amp; more',
    '• one  two\n* three\n```\ncode_here\n```\n_it_ ~no~ 2*3 snake_case',
    'Done 🎉\n\n\n\n<!here> at 10:30:45  ',
    '<https://example.com/a/very/long/path/that/keeps/going/and/going/on>',
    ':wave:',
    '',
  ]
  for (const sample of samples) {
    const once = tidyText(sample)
    assert.equal(tidyText(once), once)
  }
})

test('previewText keeps the greeting in the detail but drops it in the preview', () => {
  const raw = 'Hey Team,\n\nPlease review the plan today.'
  assert.equal(tidyText(raw), 'Hey Team,\n\nPlease review the plan today.')
  assert.equal(previewText(raw), 'Please review the plan today.')
})

test('previewText drops a greeting-only first line', () => {
  assert.equal(previewText('Hi all,\nThe build is red.'), 'The build is red.')
  assert.equal(previewText('Good morning all -\nStandup moved to 10.'), 'Standup moved to 10.')
  assert.equal(previewText('Hello!\nAre you free?'), 'Are you free?')
})

test('previewText drops a greeting at the start of a long first line', () => {
  assert.equal(previewText('Hey Team, a few Sprint 50 updates today.'), 'a few Sprint 50 updates today.')
  assert.equal(previewText('Good morning all - Happy Monday.'), 'Happy Monday.')
  assert.equal(previewText('Hey Ames! I have a question.'), 'I have a question.')
})

test('previewText keeps text that only looks like a greeting', () => {
  assert.equal(previewText('Hey can you look at this, thanks'), 'Hey can you look at this, thanks')
  assert.equal(previewText('Reminder: standup at 10'), 'Reminder: standup at 10')
  assert.equal(previewText('Hi Ames'), 'Hi Ames')
})

test('previewText keeps a message that is only a greeting', () => {
  assert.equal(previewText('Hey Team,'), 'Hey Team,')
})

test('previewText joins lines with one space and drops dividers', () => {
  assert.equal(previewText('One\n\n-----\n\nTwo\n• Three'), 'One Two • Three')
})

test('previewText is empty for an empty message', () => {
  assert.equal(previewText(''), '')
})

test('channelLabel and senderFirstName', () => {
  assert.equal(channelLabel({ kind: 'mention', channel: '#credit-karma' }), '#credit-karma')
  assert.equal(channelLabel({ kind: 'dm', channel: 'whatever' }), 'DM')
  assert.equal(channelLabel({ kind: 'channel', channel: '' }), 'DM')
  assert.equal(senderFirstName('Keith'), 'Keith')
  assert.equal(senderFirstName('Garret Mulder'), 'Garret')
  assert.equal(senderFirstName('tomas.mulder373'), 'Tomas')
  assert.equal(senderFirstName('navneet'), 'navneet')
})

test('listLine uses the channel, the first name, and the preview', () => {
  const line = listLine({
    kind: 'mention', channel: '#credit-karma', author: 'Keith Lee',
    text: 'Hey Team, a few Sprint 50 updates before the break, following our call today.',
  })
  assert.equal(line, '#credit-karma · Keith: a few Sprint 50 updates before the b…')
  assert.ok(byteLength(line) <= MAX_ITEM_BYTES)
})

test('listLine shows DM for a direct message and keeps a short line whole', () => {
  assert.equal(
    listLine({ kind: 'dm', channel: 'DM', author: 'Logan House', text: 'Sounds good :+1:' }),
    'DM · Logan: Sounds good',
  )
})

test('listLine says (no text) for a message with nothing to show', () => {
  assert.equal(listLine({ kind: 'dm', channel: 'DM', author: 'Sam', text: '' }), 'DM · Sam: (no text)')
})

test('listLine stays within 63 bytes for a message full of multi-byte characters', () => {
  const samples = ['ééééééééééééééééééééééééééééééééééé', '日本語のメッセージです。'.repeat(10), '·'.repeat(80), 'a·é日'.repeat(30)]
  for (const text of samples) {
    const line = listLine({ kind: 'mention', channel: '#日本語', author: 'Zoë', text })
    assert.ok(byteLength(line) <= MAX_ITEM_BYTES, `${byteLength(line)} bytes: ${line}`)
    assert.ok(line.endsWith('…'))
    assert.ok(!line.includes('\uFFFD'))
  }
})

test('detailHeader shows the channel, the sender, and the time', () => {
  assert.equal(
    detailHeader({ kind: 'mention', channel: '#credit-karma', author: 'Keith Lee', time: '2:19 PM' }),
    '#credit-karma · Keith Lee · 2:19 PM',
  )
  assert.equal(detailHeader({ kind: 'dm', channel: 'DM', author: 'Sam', time: '' }), 'DM · Sam')
})
