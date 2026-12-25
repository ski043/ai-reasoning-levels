// The loudness switch in the project panel, with what was measured and what was reached.
import { useEditor } from '../../state/store.ts';
import { cancelMatch, LOUDNESS_TARGET, lufs, matchLoudness, removeLoudness, resultFor, soundSignature, useLoudness } from './loudness.ts';
import { Toggle } from './fields.tsx';

const decibels = (gain: number) => {
  const db = 20 * Math.log10(gain);
  return `${db >= 0 ? '+' : '−'}${Math.abs(db).toFixed(1)} dB`;
};

export function LoudnessPanel() {
  const project = useEditor((s) => s.project)!;
  const media = useEditor((s) => s.media);
  const { busy, progress, error } = useLoudness();
  const measuring = busy === project.id;
  const match = project.loudness ?? null;
  const result = match ? resultFor(project.id, match.gain) : null;
  const stale = result && !measuring && result.sound !== soundSignature(project, media);
  const percent = Math.round(progress * 100);

  return (
    <div className="loudness">
      <Toggle
        label="Match YouTube loudness (-14 LUFS)"
        tip="Measures the whole mix and sets its level, the same in preview and export"
        checked={measuring || !!match}
        disabled={!!busy && !measuring}
        onChange={(on) => (on ? void matchLoudness() : removeLoudness())}
      />
      {measuring && (
        <div className="loudness-progress">
          <span>Measuring the whole mix… {percent}%</span>
          <button type="button" className="btn small" onClick={cancelMatch}>
            Cancel
          </button>
          <div className="progress" role="progressbar" aria-label="Measuring loudness" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}
      {!measuring && match && (
        <>
          {result ? (
            <dl className="loudness-values">
              <dt>Measured</dt>
              <dd>{lufs(result.measured)}</dd>
              <dt>Now</dt>
              <dd>{lufs(result.reaches)}</dd>
              <dt>Change</dt>
              <dd>{decibels(match.gain)}</dd>
            </dl>
          ) : (
            <p className="hint">The level is changed by {decibels(match.gain)}. Measure again to see the values.</p>
          )}
          {result && !stale && result.reaches < LOUDNESS_TARGET - 0.5 && (
            <p className="hint">Getting all the way to -14 would distort the sound, so it stops here.</p>
          )}
          {stale && <p className="hint loudness-stale">The sound has changed since it was measured.</p>}
          {(stale || !result) && (
            <button type="button" className="btn wide-button" disabled={!!busy} onClick={() => void matchLoudness()}>
              Measure again
            </button>
          )}
        </>
      )}
      {!measuring && !match && error && <p className="hint loudness-stale">{error}</p>}
    </div>
  );
}
