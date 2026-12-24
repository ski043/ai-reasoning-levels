import type { ReactNode } from 'react';
import { reconnected, saveNow } from '../../state/save';
import { useEditor, type SaveState } from '../../state/store';
import { Button, Popover } from '../../ui';
import { askAboutConflict } from '../Conflict';
import { openDialog } from '../dialog-state';
import { clockTime, troubleOf } from '../words';
import css from '../TopBar.module.css';
import own from './SaveStatus.module.css';

type Shown = 'saved' | 'saving' | 'unsaved' | 'offline' | 'conflict';
/** Waiting for a moment before sending is part of saving; only a refusal is "not saved". */
const shownState = (s: SaveState): Shown => (s.state === 'unsaved' && !s.message ? 'saving' : s.state);

const WORDS: Record<Shown, string> = {
  saved: 'Saved', saving: 'Saving', unsaved: 'Not saved', offline: 'Offline, kept on this computer', conflict: 'Changed somewhere else',
};

export function SaveStatus() {
  const save = useEditor((s) => s.save), state = shownState(save), quiet = state === 'saved' || state === 'saving';
  const words = troubleOf(save) ? 'Not on the server, kept on this computer' : WORDS[state];
  return (
    <>
      <Popover title="Saving" width={280} trigger={<Button variant="quiet" size="s" className={css.save} data-state={state}>{words}</Button>}>
        {(close) => <Details state={state} save={save} close={close} />}
      </Popover>
      <span role="status" className={own.spoken}>{quiet ? '' : words}</span>
    </>
  );
}

function Details({ state, save, close }: { state: Shown; save: SaveState; close(): void }) {
  const trouble = troubleOf(save);
  const button = (label: string, run: () => void) => <Button size="s" onClick={() => { close(); run(); }}>{label}</Button>;
  const text: Record<Shown, ReactNode> = {
    saved: <>Rushes saves every change by itself.{save.savedAt && ` Last saved at ${clockTime(save.savedAt)}.`} Earlier versions are kept, so you can always go back.</>,
    saving: 'Your last changes are on their way to the server. A copy is already on this computer.',
    unsaved: <>The server did not accept the last change. {save.message}</>,
    offline: trouble
      ? <>{trouble} You can go on editing: everything is kept on this computer, and Rushes keeps trying to save it.</>
      : 'The server does not answer. You can go on editing: everything is kept on this computer and saved as soon as the server is back, also if you close this page.',
    conflict: save.message,
  };
  return (
    <div className={own.details}>
      <p>{text[state]}</p>
      <div className={own.actions}>
        {state === 'offline' && button('Try now', reconnected)}
        {state === 'unsaved' && button('Try again', saveNow)}
        {state === 'conflict' ? button('Decide what to keep', askAboutConflict) : button('Version history', () => openDialog('versions'))}
      </div>
    </div>
  );
}
