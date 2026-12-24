// Words that nobody would miss, in the languages the recogniser knows best.
import { plain, type HeardWord } from './heard';
import type { WordSpan } from './cut';

interface Fillers { /** Mere sounds. */ sounds: string; /** Words and phrases that often only fill, but not always. */ habits: string }

/** Sounds that mean nothing in any language. "um" is not one of them: it is a word in German and Portuguese. */
const EVERYWHERE = 'uh uhh uhm uhmm hm hmm hmmm mmm erm ehm ähm öhm';
const FILLERS: Record<string, Fillers> = {
  en: { sounds: 'um umm ummm er err ah ahh eh', habits: 'like, basically, actually, literally, honestly, you know, i mean, kind of, sort of, i guess' },
  de: { sounds: 'äh ähh ähhm öh', habits: 'halt, quasi, sozusagen, irgendwie, eigentlich, eben, naja, tja, also, genau, sag ich mal' },
  fr: { sounds: 'euh euhh heu um', habits: 'genre, en fait, du coup, quoi, ben, bah, hein, tu vois, voilà, disons' },
  es: { sounds: 'eh ehh um', habits: 'o sea, este, bueno, pues, digamos, sabes, en plan, básicamente' },
  it: { sounds: 'eh um', habits: 'cioè, tipo, allora, boh, beh, praticamente, diciamo, insomma, in pratica' },
  pt: { sounds: 'ahn hã eh', habits: 'tipo, né, então, assim, digamos, basicamente' },
  nl: { sounds: 'eh um', habits: 'zeg maar, nou, eigenlijk, gewoon, weet je, een beetje' },
  pl: { sounds: 'eee yyy', habits: 'no, wiesz, jakby, w sumie, generalnie' },
};

export interface Filler extends WordSpan { /** As it is listed: "you know". */ name: string; /** A mere sound, not a word that may mean something here. */ sound: boolean }

const listOf = (language: string | null) => {
  const own = FILLERS[language ?? ''], sounds = [EVERYWHERE, own?.sounds ?? ''].join(' ').split(' ').filter(Boolean);
  const habits = own ? own.habits.split(', ') : [];
  return new Map([...habits.map((h) => [h, false] as const), ...sounds.map((s) => [s, true] as const)]);
};

/** Filler words in what is said. `languageOf`: the language of a file. */
export function fillersIn(words: readonly HeardWord[], languageOf: (mediaId: string) => string | null): Filler[] {
  const lists = new Map<string | null, Map<string, boolean>>(), said = words.map((w) => plain(w.text)), out: Filler[] = [];
  for (let i = 0; i < words.length; i++) {
    const language = languageOf(words[i].mediaId);
    if (!lists.has(language)) lists.set(language, listOf(language));
    const known = lists.get(language)!;
    for (let n = 3; n > 0; n--) {
      const name = said.slice(i, i + n).join(' '), sound = i + n <= words.length ? known.get(name) : undefined;
      if (sound === undefined) continue;
      out.push({ from: i, to: i + n - 1, name, sound });
      i += n - 1;
      break;
    }
  }
  return out;
}
