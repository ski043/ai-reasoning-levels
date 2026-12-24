// The languages Whisper knows, with the two-letter codes it uses itself, in the order of their names.

const CODES = 'af am ar as az ba be bg bn bo br bs ca cs cy da de el en es et eu fa fi fo fr gl gu ha he hi hr ht hu hy id is it ja jw ka kk km kn ko la lb ln lo lt lv mg mi mk ml mn mr ms mt my ne nl nn no oc pa pl ps pt ro ru sa sd si sk sl sn so sq sr su sv sw ta te tg th tk tl tr tt uk ur uz vi yi yo zh';

const names = new Intl.DisplayNames('en', { type: 'language' });
/** Whisper's code for Javanese is an old one that nobody else knows. */
const nameOf = (code: string) => names.of(code === 'jw' ? 'jv' : code)!;

export const LANGUAGES: { code: string; name: string }[] = CODES.split(' ').map((code) => ({ code, name: nameOf(code) })).sort((a, b) => a.name.localeCompare(b.name, 'en'));

export const isLanguage = (code: string) => LANGUAGES.some((l) => l.code === code);
