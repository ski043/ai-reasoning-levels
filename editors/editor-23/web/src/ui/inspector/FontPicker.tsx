// A font menu that shows every face in its own letters: the bundled ones, the ones people
// have added, and the way to add another.
import { Check, ChevronDown, LoaderCircle, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChangeEvent } from 'react';
import { customFonts, DEFAULT_FONT, FONTS, fontDef, knownFont } from '../../../../shared/fonts.ts';
import type { FontDef } from '../../../../shared/fonts.ts';
import { addFontFile, deleteFont, fontState, onFontLoaded, refreshFonts } from '../../engine/fonts.ts';
import { useEditor } from '../../state/store.ts';
import { confirmDialog } from '../common/Confirm.tsx';
import { Popover } from '../common/Popover.tsx';

const family = (key: string) => `"${fontDef(key).family}", sans-serif`;
const failed = (e: unknown, otherwise: string) => useEditor.getState().toast(e instanceof Error ? e.message : otherwise, 'error');
const line = { height: 1, margin: '5px 6px', background: 'var(--line-2)' };
const heading = { padding: '2px 10px 4px', fontSize: 11.5, color: 'var(--text-3)' };

export function FontPicker({ value, mixed, onChange }: { value: string | undefined; mixed?: boolean; onChange(key: string): void }) {
  const button = useRef<HTMLButtonElement>(null);
  // outside the popover: the file dialog must be able to answer after it has closed
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  // fonts arrive and go while the menu is open
  useSyncExternalStore(onFontLoaded, () => fontState.generation);
  useEffect(() => {
    if (open) void refreshFonts();
  }, [open]);

  const key = value ?? DEFAULT_FONT;
  const current = fontDef(key);
  const missing = key.startsWith('custom-') && !knownFont(key);
  const own = customFonts();

  const add = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAdding(true);
    try {
      onChange(await addFontFile(file));
      setOpen(false);
    } catch (error) {
      failed(error, 'The font could not be added.');
    }
    setAdding(false);
  };

  const remove = async (font: FontDef) => {
    setOpen(false);
    const ok = await confirmDialog({
      title: 'Delete this font?',
      message: `“${font.label}” is removed for everyone who uses this server.`,
      confirm: 'Delete font',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteFont(font.key);
    } catch (error) {
      failed(error, 'The font could not be deleted.');
    }
  };

  const option = (f: FontDef) => (
    <button
      key={f.key}
      role="option"
      aria-selected={!mixed && f.key === key}
      style={{ fontFamily: family(f.key), minWidth: 0 }}
      onClick={() => {
        onChange(f.key);
        setOpen(false);
      }}
    >
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.label}</span>
      {!mixed && f.key === key && <Check size={13} />}
    </button>
  );

  return (
    <>
      <button ref={button} className="input font-button" aria-label="Font" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span style={mixed ? undefined : { fontFamily: family(current.key) }}>{mixed ? 'Mixed' : missing ? 'Missing font' : current.label}</span>
        <ChevronDown size={13} />
      </button>
      <input ref={input} type="file" accept=".ttf,.otf,font/ttf,font/otf" hidden onChange={(e) => void add(e)} aria-label="Font file" />
      {open && (
        <Popover anchor={button} onClose={() => setOpen(false)} className="font-list">
          <div role="listbox" aria-label="Fonts">
            {own.length > 0 && (
              <>
                <div style={heading} role="presentation">Your fonts</div>
                {own.map((f) => (
                  <div key={f.key} role="presentation" style={{ display: 'flex', alignItems: 'center' }}>
                    {option(f)}
                    <button
                      type="button"
                      aria-label={`Delete the font ${f.label}`}
                      title="Delete this font"
                      style={{ width: 30, flex: 'none', justifyContent: 'center', padding: 0, color: 'var(--text-3)' }}
                      onClick={() => void remove(f)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
                <div style={line} role="presentation" />
              </>
            )}
            {FONTS.map(option)}
          </div>
          {/* stays in view however long the list is */}
          <div style={{ position: 'sticky', bottom: -5, margin: '0 -5px -5px', padding: '0 5px 5px', background: 'var(--bg-2)' }}>
            <div style={{ ...line, margin: '0 6px 5px' }} />
            <button type="button" disabled={adding} style={{ justifyContent: 'flex-start', gap: 7, fontSize: 13 }} onClick={() => input.current?.click()}>
              {adding ? <LoaderCircle size={13} className="spin" /> : <Plus size={13} />} Add a font...
            </button>
          </div>
        </Popover>
      )}
    </>
  );
}
