// Whisper writes in tokens: pieces of words, numbered. This turns them into bytes and back.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Files { vocab: Record<string, number>; merges: (string | [string, string])[] }

/** The vocabulary spells bytes as printable characters: those that are printable stand for themselves, the others follow after 255. */
const SPELLING = (() => {
  const out: string[] = [];
  let next = 256;
  for (let b = 0; b < 256; b++) {
    const printable = (b >= 0x21 && b <= 0x7e) || (b >= 0xa1 && b <= 0xac) || b >= 0xae;
    out.push(String.fromCharCode(printable ? b : next++));
  }
  return out;
})();

export class Tokens {
  private readonly pieces: Buffer[] = [];
  private readonly ids: Map<string, number>;
  private readonly ranks: Map<string, number>;

  constructor(folder: string) {
    const { vocab, merges } = (JSON.parse(readFileSync(join(folder, 'tokenizer.json'), 'utf8')) as { model: Files }).model;
    this.ids = new Map(Object.entries(vocab));
    this.ranks = new Map(merges.map((m, i) => [typeof m === 'string' ? m : m.join(' '), i]));
    const byteOf = new Map(SPELLING.map((c, b) => [c, b]));
    for (const [text, id] of this.ids) this.pieces[id] = Buffer.from([...text].map((c) => byteOf.get(c) ?? 0));
  }

  /** The bytes of one token. A character may be spread over several tokens. */
  bytes(token: number): Buffer { return this.pieces[token] ?? Buffer.alloc(0); }

  decode(tokens: number[]): string { return Buffer.concat(tokens.map((t) => this.bytes(t))).toString('utf8'); }

  encode(text: string): number[] {
    return (text.match(/ ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+/gu) ?? []).flatMap((word) => {
      let parts = [...Buffer.from(word)].map((b) => SPELLING[b]);
      for (;;) {
        let best = -1, rank = Infinity;
        for (let i = 0; i + 1 < parts.length; i++) {
          const r = this.ranks.get(`${parts[i]} ${parts[i + 1]}`);
          if (r !== undefined && r < rank) { rank = r; best = i; }
        }
        if (best < 0) break;
        parts = parts.toSpliced(best, 2, parts[best] + parts[best + 1]);
      }
      return parts.map((p) => this.ids.get(p)!);
    });
  }
}
