// Speech for tests, made by the voices of macOS and kept in test/.fixtures. Where each phrase begins and ends is known,
// because every phrase is spoken alone and put into the file at a place of our choice.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SpokenWord } from '@shared/speech';
import { dir } from '../fixtures.mjs';

export const canSpeak = existsSync('/usr/bin/say');
const folder = join(dir, 'speech');
const RATE = 48_000;

export interface Phrase { text: string; start: number; end: number }
export interface Speech { path: string; phrases: Phrase[]; duration: number }

export const ENGLISH: [string, number][] = [
  ['Hey guys, welcome back to the channel.', 0.6],
  ['Um, so today I want to talk about something that a lot of you have been asking for.', 1.5],
  ['The first thing you need to understand is that light gets softer when it is bigger and closer.', 0.4],
  ['You can see the difference right away.', 3],
  ['Turn off the ceiling light, close the curtains, or buy a lamp with the same color as the sun.', 0.8],
  ['If this helped you, leave a comment below and tell me what I should try next.', 0.5],
  ['Thanks for watching, and see you in the next one.', 1],
];
export const GERMAN: [string, number][] = [
  ['Hallo Leute, willkommen zurück auf dem Kanal.', 0.6],
  ['Heute möchte ich über etwas sprechen, das viele von euch gefragt haben.', 1.5],
  ['Man sieht den Unterschied sofort.', 0.4],
  ['Ich habe diese Platte für wenig Geld gekauft und benutze sie in fast jedem Video.', 3],
  ['Schaltet die Deckenlampe aus, schließt die Vorhänge oder kauft eine Lampe mit der gleichen Farbe wie die Sonne.', 0.8],
  ['Danke fürs Zuschauen und bis zum nächsten Mal.', 1],
];
/** Single words with pauses between them, for times. */
export const WORDS: [string, number][] = 'yesterday|seven|children|walked|through|the|garden|and|found|a|wooden|table|under|some|apple|trees'.split('|').map((w, i) => [w, [0.05, 0.3, 0.12, 0.6][i % 4]]);

/** Makes the file once. The first phrase begins after one second. */
export function speech(name: string, voice: string, phrases: [string, number][]): Speech {
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${name}.wav`), notes = join(folder, `${name}.json`);
  if (existsSync(notes)) return JSON.parse(readFileSync(notes, 'utf8')) as Speech;
  const parts = [silence(1)], spans: Phrase[] = [];
  let at = parts[0].length;
  for (const [text, pause] of phrases) {
    const sound = say(voice, text);
    spans.push({ text, start: at / RATE, end: (at + sound.length) / RATE });
    parts.push(sound, silence(pause));
    at += sound.length + parts.at(-1)!.length;
  }
  writeWav(path, parts);
  const result = { path, phrases: spans, duration: at / RATE };
  writeFileSync(notes, JSON.stringify(result));
  return result;
}

/** The same speech again and again. `times` files of a minute need no more time than one. */
export function repeated(source: Speech, times: number, path: string): Speech {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-stream_loop', String(times - 1), '-i', source.path, '-c', 'copy', path]);
  const phrases = Array.from({ length: times }, (_, n) => source.phrases.map((p) => ({ ...p, start: p.start + n * source.duration, end: p.end + n * source.duration }))).flat();
  return { path, phrases, duration: source.duration * times };
}

const silence = (seconds: number): Int16Array => new Int16Array(Math.round(seconds * RATE));

function say(voice: string, text: string): Int16Array {
  const file = join(folder, `say-${process.pid}.aiff`);
  execFileSync('say', ['-v', voice, '-o', file, text]);
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  rmSync(file);
  const sound = new Int16Array(new Uint8Array(bytes).buffer), loud = (x: number) => Math.abs(x) > 300;
  return sound.slice(sound.findIndex(loud), sound.findLastIndex(loud) + 1);
}

function writeWav(path: string, parts: Int16Array[]) {
  const data = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))), head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([head, data]));
}

// -------------------------------------------------------------- comparing

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter(Boolean);

/** Part of the words that is wrong, missing or too much. */
export function wordErrors(said: Phrase[], heard: SpokenWord[]): number {
  const a = plain(said.map((p) => p.text).join(' ')), b = plain(heard.map((w) => w.text).join(' '));
  let above = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let k = 1; k <= b.length; k++) row.push(Math.min(above[k] + 1, row[k - 1] + 1, above[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1)));
    above = row;
  }
  return above[b.length] / Math.max(1, a.length);
}

/** For the beginning and the end of each phrase: how far the nearest edge of a word is away, in seconds. */
export function edgeErrors(said: Phrase[], heard: SpokenWord[]): number[] {
  return said.flatMap((p) => [Math.min(...heard.map((w) => Math.abs(w.start - p.start))), Math.min(...heard.map((w) => Math.abs(w.end - p.end)))]);
}

/** What must hold for the words of every transcript. */
export function problemsIn(words: SpokenWord[], duration: number): string[] {
  return words.flatMap((w, i) => [
    ...(w.text && w.text === w.text.trim() && !/\s/.test(w.text) ? [] : [`text "${w.text}"`]),
    ...(w.end > w.start ? [] : [`"${w.text}" has no length`]),
    ...(w.start >= (words[i - 1]?.end ?? 0) && w.end <= duration + 0.001 ? [] : [`"${w.text}" at ${w.start}-${w.end} after ${words[i - 1]?.end}`]),
  ]);
}
