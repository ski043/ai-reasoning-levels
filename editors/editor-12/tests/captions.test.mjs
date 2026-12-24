import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCaptions, downloadCaptions } from '../src/captions.ts'
import { makeTitle } from '../src/model.ts'

test('read numbered SRT with BOM, CRLF, overlapping cues, multiline text and styling', () => {
  const srt = [
    '\ufeff1',
    '00:00:03,250 --> 00:00:04,007',
    '<i>One</i>',
    'line &amp; another',
    ' ',
    '2',
    '00:00:01,900 --> 00:00:03,255',
    '{\\an8}Second cue',
    ''
  ].join('\r\n')
  const cues = parseCaptions(srt)
  assert.deepEqual(
    cues.map((c) => [c.start, c.end, c.text]),
    [
      [1.9, 3.255, 'Second cue'],
      [3.25, 4.007, 'One\nline & another']
    ]
  )
  assert.notEqual(cues[0].id, cues[1].id)
  const { font, bold, shadow, y, size, background } = cues[0]
  assert.deepEqual([font, bold, shadow, y, size, background], ['Inter', true, true, 0.86, 0.05, '#111119db'])
})

test('WebVTT cue IDs, voice tags, entities, short times, hour times and positioning settings', () => {
  const vtt = [
    'WEBVTT - test file',
    'Language: en',
    '',
    'NOTE ignore this block',
    '00:01.000 --> 00:02.000',
    'Ignored',
    '',
    'STYLE',
    '::cue { color: lime; }',
    '',
    'first cue',
    '00:04.150 --> 00:07.200 line:0 position:20% align:start',
    '<v Lea><c.note>4 &lt; 5 &#x1f389;</c></v>',
    '',
    '01:02:03.040 --> 01:02:07.900',
    'Olá <00:00:02.200>世界<br/>ok'
  ].join('\n')
  assert.deepEqual(
    parseCaptions(vtt).map((c) => [c.start, c.end, c.text]),
    [
      [4.15, 7.2, '4 < 5 🎉'],
      [3723.04, 3727.9, 'Olá 世界\nok']
    ]
  )
})

test('reject malformed times, empty cues and unrelated files', () => {
  for (const text of [
    '',
    'WEBVTT',
    'ordinary prose',
    '00:02 --> 00:01\nlate',
    '00:62 --> 01:08\nbad',
    '01:09 --> 01:09\nzero',
    '00:01 --> 00:04\n<i></i>',
    '1\n00:00:01,100 --> 00:00:03,000'
  ]) {
    assert.deepEqual(parseCaptions(text), [])
  }
})

test('SRT download is sorted and millisecond-accurate without mutating the timeline', async () => {
  const project = {
    name: 'My:video',
    titles: [
      makeTitle(62.9, { text: 'Outro', end: 63.025 }),
      makeTitle(59.9999, { text: '字幕\nA & <i>B</i>', end: 62.8011 }),
      makeTitle(20, { text: '' })
    ]
  }
  let file
  const link = {
    click() {
      file = fetch(this.href).then((r) => r.text())
    },
    remove() {}
  }
  globalThis.document = { createElement: () => link, body: { appendChild() {} } }
  try {
    downloadCaptions(project)
  } finally {
    delete globalThis.document
  }
  const text = await file
  assert.equal(project.titles[0].text, 'Outro')
  assert.equal(link.download, 'My-video.srt')
  assert.match(text, /^1\r\n00:01:00,000 --> 00:01:02,801\r\n/)
  assert.deepEqual(
    parseCaptions(text).map((t) => [t.start, t.end, t.text]),
    [
      [60, 62.801, '字幕\nA & <i>B</i>'],
      [62.9, 63.025, 'Outro']
    ]
  )
})
