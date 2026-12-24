import { useMemo } from 'react';
import { Checkbox, Combobox, Field, type ComboOption } from '../ui';
import { useSpeech } from './state';
import type { SpeechPlace } from './tracks';
import css from './SpeechChoices.module.css';

const FIRST = navigator.languages?.map((l) => l.slice(0, 2)) ?? [];

/** The languages, with the ones of this person at the top. */
function useLanguages(): ComboOption[] {
  const languages = useSpeech((s) => s.info?.languages);
  return useMemo(() => {
    const all = languages ?? [], own = all.filter((l) => FIRST.includes(l.code)), option = (l: { code: string; name: string }): ComboOption => ({ value: l.code, label: l.name });
    return [{ value: 'auto', label: 'Detect the language' }, ...own.map(option), ...all.filter((l) => !own.includes(l)).map(option)];
  }, [languages]);
}

/** Which tracks to listen to, and in which language, if that still matters. */
export function SpeechChoices({ place, language, onLanguage }: { place: SpeechPlace; language: string; onLanguage?(code: string): void }) {
  const languages = useLanguages(), { sources, tracks, setTracks } = place;
  return (
    <>
      <Field label="Where somebody speaks">
        {sources.length ? <div className={css.sources}>{sources.map((s) => (
          <Checkbox key={s.track} checked={tracks.includes(s.track)} detail={s.detail} onChange={(on) => setTracks(on ? [...tracks, s.track] : tracks.filter((t) => t !== s.track))}>{s.label}</Checkbox>
        ))}</div> : <p className={css.note}>There is no sound on the timeline yet. Add your clips first.</p>}
      </Field>
      {onLanguage && <Field label="Language"><Combobox size="m" className={css.language} label="Language" options={languages} value={language} onChange={onLanguage} searchPlaceholder="Search languages" empty="No such language" /></Field>}
    </>
  );
}
