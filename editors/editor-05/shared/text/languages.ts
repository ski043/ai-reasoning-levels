/** Languages in which speech is recognised well. */
export const LANGUAGES: readonly { id: string; label: string }[] = [
  ['en', 'English'], ['de', 'German'], ['es', 'Spanish'], ['fr', 'French'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['pl', 'Polish'], ['tr', 'Turkish'],
  ['ru', 'Russian'], ['uk', 'Ukrainian'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['id', 'Indonesian'], ['vi', 'Vietnamese'], ['th', 'Thai'],
  ['sv', 'Swedish'], ['da', 'Danish'], ['no', 'Norwegian'], ['fi', 'Finnish'], ['cs', 'Czech'], ['sk', 'Slovak'], ['sl', 'Slovenian'], ['hr', 'Croatian'], ['hu', 'Hungarian'], ['ro', 'Romanian'],
  ['bg', 'Bulgarian'], ['el', 'Greek'], ['he', 'Hebrew'], ['fa', 'Persian'], ['ur', 'Urdu'], ['ta', 'Tamil'], ['ms', 'Malay'], ['ca', 'Catalan'], ['lt', 'Lithuanian'], ['lv', 'Latvian'], ['et', 'Estonian'],
].map(([id, label]) => ({ id, label }));

/** Writing without spaces between the words. */
const SPACELESS = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
export const isSpaceless = (text: string): boolean => SPACELESS.test(text);

/** Puts words together to a text, with spaces where the language has them. */
export const joinWords = (words: readonly string[]): string =>
  words.reduce((text, w) => (text === '' ? w : isSpaceless(w[0]) && isSpaceless(text[text.length - 1]) ? text + w : `${text} ${w}`), '');
