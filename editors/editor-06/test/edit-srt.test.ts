import { describe, expect, it } from 'vitest';
import { chapterTime, decodeText, parseSubtitles, readSubtitles, toSrt, toTranscript, toVtt, youtubeChapters } from '../src/client/edit/srt';

const cue = (start: number, end: number, text: string) => ({ start, end, text });

describe('reading subtitles', () => {
  it('reads a normal .srt with several lines, Windows line ends and a BOM', () => {
    expect(parseSubtitles('\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\nHello\r\nthere\r\n\r\n2\r\n01:02:03,004 --> 01:02:04,000\r\nBye\r\n'))
      .toEqual([cue(1.5, 3, 'Hello\nthere'), cue(3723.004, 3724, 'Bye')]);
  });
  it('reads .vtt with header, notes, styles, cue settings, tags and entities', () => {
    const vtt = 'WEBVTT - Title\nKind: captions\n\nSTYLE\n::cue { color: red }\n\nNOTE a remark\nover two lines\n\nintro\n00:01.000 --> 00:02.500 align:start position:10%\n<v Anna><i>Tom &amp; Jerry</i> &lt;3 &#233;\n\n00:03.000 --> 00:04.000\nNext';
    expect(parseSubtitles(vtt)).toEqual([cue(1, 2.5, 'Tom & Jerry <3 é'), cue(3, 4, 'Next')]);
  });
  it('gets along with missing numbers, missing blank lines, dots, short times and a wrong order', () => {
    const srt = '00:00:05.5 --> 00:00:06.25\nLater\n2\n0:00:01,000 -> 0:00:02,000\nFirst {\\an8}\n00:00:03,000 --> 00:00:04,000\nMiddle';
    expect(parseSubtitles(srt)).toEqual([cue(1, 2, 'First'), cue(3, 4, 'Middle'), cue(5.5, 6.25, 'Later')]);
  });
  it('takes away only the tags both formats know, and decodes every kind of sign', () => {
    const text = (line: string) => parseSubtitles(`1\n00:00:01,000 --> 00:00:02,000\n${line}\n`)[0]?.text;
    expect(text("I&#x27;m 5 < 6 and 7 > 3 <i>x</i>")).toBe("I'm 5 < 6 and 7 > 3 x");
    expect(text('<I>a</I> <b>b</b> <u>c</u> <s>d</s> <font color="#fff">e</font> <c.yellow.bg_blue>f</c> <v.loud Anna Maria>g</v> <lang en-GB>h</lang> <ruby>i<rt>j</rt></ruby> <00:00:01.500>k <01:02.000>l')).toBe('a b c d e f g h ij k l');
    expect(text('if a<b and c>d, <3 <T> <Enter> <br')).toBe('if a<b and c>d, <3 <T> <Enter> <br');
    expect(text('one<br>two<br/>three')).toBe('one\ntwo\nthree');
    expect(text('&eacute;&Auml;&szlig;&yuml;&hellip;&ndash;&euro;&#8364;&#X20ac;&nbsp;&amp;lt; &unknown; & &;')).toBe('éÄßÿ…–€€€ &lt; &unknown; & &;');
    expect(text('a&#0;&#xD800;b')).toBe('a\uFFFD\uFFFDb');
  });
  it('keeps lines that are only a number', () => {
    expect(parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\n42\n\n2\n00:00:03,000 --> 00:00:04,000\nIn\n1984\n')).toEqual([cue(1, 2, '42'), cue(3, 4, 'In\n1984')]);
  });
  it('drops empty and backward cues and is not upset by other files', () => {
    expect(parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\n\n2\n00:00:05,000 --> 00:00:04,000\nx')).toEqual([]);
    expect(parseSubtitles('hello')).toEqual([]);
    expect(parseSubtitles('&#99999999999; 00:00:01 --> 00:00:02\n&#99999999999;x').length).toBe(1);
  });
});

describe('files of other programs', () => {
  const srt = '1\r\n00:00:01,000 --> 00:00:02,000\r\nZoë – “naïve” Straße, 5 €\r\n', words = 'Zoë – “naïve” Straße, 5 €';
  const wide = (text: string, big: boolean) => Uint8Array.from([...text].flatMap((c) => { const n = c.charCodeAt(0), two = [n & 255, n >> 8]; return big ? two.reverse() : two; }));
  const SPECIAL: Record<string, number> = { '–': 0x96, '“': 0x93, '”': 0x94, '€': 0x80 };
  const old = (text: string) => Uint8Array.from([...text].map((c) => SPECIAL[c] ?? c.charCodeAt(0)));
  it.each<[string, Uint8Array]>([
    ['UTF-8', new TextEncoder().encode(srt)], ['UTF-8 with a mark', new TextEncoder().encode(`\uFEFF${srt}`)],
    ['UTF-16 with a mark', wide(`\uFEFF${srt}`, false)], ['UTF-16 the other way round', wide(`\uFEFF${srt}`, true)], ['UTF-16 without a mark', wide(srt, false)], ['UTF-16 the other way round without a mark', wide(srt, true)],
    ['Windows-1252', old(srt)],
  ])('reads %s', async (_, bytes) => {
    expect(await readSubtitles(new Blob([bytes as BlobPart]))).toEqual([cue(1, 2, words)]);
  });
  it('does not give up on UTF-8 because of one damaged letter', () => {
    const bytes = [...new TextEncoder().encode('Zoë – naïve Straße')];
    expect(decodeText(Uint8Array.from([...bytes, 0xc3]))).toBe('Zoë – naïve Straße\uFFFD');
    expect(decodeText(new Uint8Array())).toBe('');
  });
});

describe('writing', () => {
  const cues = [cue(3661.0004, 3662.9999, 'b <c> & d'), cue(0, 1.2, 'a\n\nsecond')];
  it('writes .srt in order', () => {
    expect(toSrt(cues)).toBe('1\n00:00:00,000 --> 00:00:01,200\na\nsecond\n\n2\n01:01:01,000 --> 01:01:03,000\nb <c> & d\n');
  });
  it('writes .vtt that reads back the same', () => {
    expect(toVtt(cues)).toContain('b &lt;c&gt; &amp; d');
    expect(parseSubtitles(toVtt(cues)).map((c) => c.text)).toEqual(['a\nsecond', 'b <c> & d']);
  });
  it('makes a transcript with paragraphs at pauses', () => {
    expect(toTranscript([cue(0, 1, 'One\ntwo'), cue(1.5, 2, 'three.'), cue(5, 6, 'Four')])).toBe('One two three.\n\nFour');
  });
});

describe('chapters', () => {
  const marker = (t: number, name: string, chapter = true) => ({ id: name + t, t, name, chapter });
  it('writes times as YouTube reads them', () => {
    expect([0, 65, 3725.9, 59.9999].map(chapterTime)).toEqual(['0:00', '1:05', '1:02:05', '1:00']);
  });
  it('starts at 0:00 and lists only chapter markers', () => {
    const c = youtubeChapters({ markers: [marker(60, 'Second'), marker(20, 'First'), marker(30, 'Note', false)] }, 100);
    expect(c.text).toBe('0:00 Intro\n0:20 First\n1:00 Second');
    expect(c.problems).toEqual([]);
  });
  it('says what YouTube would not accept', () => {
    expect(youtubeChapters({}, 100).problems).toHaveLength(1);
    expect(youtubeChapters({ markers: [marker(0, 'A'), marker(5, 'B')] }, 100).problems).toHaveLength(2);
  });
});
