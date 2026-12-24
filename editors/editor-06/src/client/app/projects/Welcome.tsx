import { useState } from 'react';
import { FORMATS, type FormatId } from '../../edit/ops';
import { messageOf } from '../../state/api';
import { notify } from '../../state/store';
import { Button } from '../../ui';
import { openDialog } from '../dialog-state';
import { choosePackage } from '../files/packages';
import { startProject } from '../route';
import css from './Projects.module.css';

const FIRST: { id: FormatId; title: string; text: string }[] = [
  { id: 'youtube', title: 'A YouTube video', text: 'Wide, 16:9' },
  { id: 'shorts', title: 'A Short or Reel', text: 'Tall, 9:16' },
  { id: 'square', title: 'A square post', text: '1:1' },
];

/** The list of projects before there is one. */
export function Welcome() {
  const [busy, setBusy] = useState(false);
  const begin = (format: FormatId) => {
    setBusy(true);
    startProject({ format }).catch((e: unknown) => notify({ kind: 'error', text: messageOf(e) })).finally(() => setBusy(false));
  };
  return (
    <section className={css.welcome}>
      <h2 className={css.hello}>Good to have you here</h2>
      <p className={css.intro}>Rushes is a place to make a whole video, from raw footage to the finished file. Bring in what you filmed, keep the good parts, add titles and music, and export it. Everything stays on this computer and is saved by itself.</p>
      <h3 className={css.ask}>What do you want to make?</h3>
      <div className={css.starts}>
        {FIRST.map((f) => {
          const { width, height } = FORMATS.find((x) => x.id === f.id)!, scale = 56 / Math.max(width, height);
          return (
            <button key={f.id} type="button" className={css.begin} disabled={busy} onClick={() => begin(f.id)}>
              <span className={css.shapeBox}><span className={css.shape} style={{ width: width * scale, height: height * scale }} /></span>
              <span className={css.beginTitle}>{f.title}</span>
              <span className={css.beginText}>{f.text}</span>
            </button>
          );
        })}
      </div>
      <p className={css.other}>Or drop your files anywhere in this window. <Button variant="quiet" size="s" onClick={() => openDialog('new-project')}>Choose another size</Button><Button variant="quiet" size="s" onClick={choosePackage}>Open project file</Button></p>
    </section>
  );
}
