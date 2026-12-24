import { useEffect, useMemo, useState } from 'react';
import type { Command } from '../../edit/commands';
import { cx, isMac } from '../../ui';
import { keyMap, keyRows, namesIn, parseKeys, readLayout, shortTitle, type Key, type Mod } from './keyboard';
import css from './Shortcuts.module.css';

const MOD_OF: Record<string, Mod> = isMac ? { Shift: 'Shift', Alt: 'Alt', Meta: 'Mod', Control: 'Ctrl' } : { Shift: 'Shift', Alt: 'Alt', Control: 'Mod' };

/** Modifier keys that are down right now. */
export function useHeldKeys(): Mod[] {
  const [held, setHeld] = useState<Mod[]>([]);
  useEffect(() => {
    const off = new AbortController(), { signal } = off;
    const isDown = (e: KeyboardEvent, m: Mod) => ({ Shift: e.shiftKey, Alt: e.altKey, Mod: isMac ? e.metaKey : e.ctrlKey, Ctrl: isMac && e.ctrlKey })[m];
    const read = (e: KeyboardEvent) => { if (e.key in MOD_OF) setHeld((['Ctrl', 'Shift', 'Alt', 'Mod'] as const).filter((m) => isDown(e, m))); };
    window.addEventListener('keydown', read, { signal, capture: true });
    window.addEventListener('keyup', read, { signal, capture: true });
    window.addEventListener('blur', () => setHeld([]), { signal });
    return () => off.abort();
  }, []);
  return held;
}

interface KeyboardProps {
  all: readonly Command[];
  /** The keys that are held, as text of layerOf(). */
  layer: string;
  /** While searching: the only commands to show. */
  found: readonly Command[] | null;
  /** Id of the command the pointer is on. */
  pointed: string | null;
  onPoint(id: string | null): void;
  onMod(m: Mod): void;
  onChoose(id: string): void;
}

/** The keyboard as a picture, with what each key does. */
export function Keyboard({ all, layer, found, pointed, onPoint, onMod, onChoose }: KeyboardProps) {
  const [rows, setRows] = useState(() => keyRows(null)), maps = useMemo(() => keyMap(all), [all]);
  useEffect(() => { let on = true; void readLayout().then((l) => { if (on && l) setRows(keyRows(l)); }); return () => { on = false; }; }, []);
  const map = maps.get(layer), held = layer.split('+');
  const commandOf = (k: Key) => namesIn(k, layer).map((n) => map?.get(n)).find(Boolean);
  return (
    <div className={css.keyboard} role="group" aria-label="Keyboard">
      {rows.map((row, i) => (
        <div key={i} className={css.row}>
          {row.map((k) => {
            const style = { flexGrow: k.w ?? 1, flexBasis: 0 };
            if (k.mod) return <button key={k.code} type="button" tabIndex={k.code.endsWith('Left') ? 0 : -1} style={style} className={cx(css.key, css.mod, held.includes(k.mod) && css.held)} aria-pressed={held.includes(k.mod)} onClick={() => onMod(k.mod!)}><span className={css.cap}>{k.label}</span></button>;
            const c = commandOf(k), quiet = !!found && !!c && !found.includes(c);
            return (
              <div
                key={k.code} style={style} className={cx(css.key, c && !quiet && css.used, c && c.id === pointed && css.pointedKey)} title={c?.title}
                onPointerEnter={() => c && layer === parseKeys(c.keys[0]).layer && onPoint(c.id)} onPointerLeave={() => onPoint(null)} onClick={() => c && onChoose(c.id)}
              >
                <span className={css.cap}>{k.label}</span>
                {c && <span className={css.does}>{shortTitle(c)}</span>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
