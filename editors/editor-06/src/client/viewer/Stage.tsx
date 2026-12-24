import { useLayoutEffect, useRef } from 'react';
import { Loupe } from './Loupe';
import { runStage } from './run-stage';
import { attachField, composing, textKey, typed } from './text';
import { useViewer } from './view';
import css from './Stage.module.css';

/** The picture with everything that can be taken hold of. */
export function Stage() {
  const surface = useRef<HTMLDivElement>(null), picture = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null), readout = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => runStage({ surface: surface.current!, picture: picture.current!, over: over.current!, readout: readout.current! }), []);
  const writing = useViewer((s) => (s.mode.type === 'text' ? s.mode.id : null)), picking = useViewer((s) => s.mode.type === 'pick');
  return (
    <>
      <div
        ref={surface} data-stage className={css.surface} tabIndex={0} role="application" aria-label="Picture"
        aria-description="Arrow keys move what is selected, with Shift by ten pixels. Enter edits its text or crops it."
      >
        <canvas ref={picture} className={css.picture} aria-hidden />
        <canvas ref={over} className={css.over} aria-hidden />
      </div>
      {writing && <TextInput key={writing} />}
      {picking && <Loupe />}
      <div ref={readout} className={css.readout} aria-hidden />
    </>
  );
}

/** Takes the typing for the title on the picture. Nothing of it can be seen. */
function TextInput() {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { attachField(field.current); return () => attachField(null); }, []);
  return (
    <textarea
      ref={field} className={css.field} aria-label="Text of the title" wrap="off" rows={1} autoComplete="off" autoCorrect="off" spellCheck={false}
      onInput={typed} onCompositionStart={() => composing(true)} onCompositionEnd={() => composing(false)}
      onKeyDown={(e) => { if (textKey(e.nativeEvent)) { e.preventDefault(); e.stopPropagation(); } }}
    />
  );
}
