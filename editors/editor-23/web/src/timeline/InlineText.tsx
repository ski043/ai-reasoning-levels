// A text field laid over the timeline for renaming markers and editing titles and captions.
import { useEffect, useRef, useState } from 'react';
import { closeEditor, useTimelineUI } from './uiStore.ts';
import type { InlineEditor } from './uiStore.ts';

function Field({ editor }: { editor: InlineEditor }) {
  const [value, setValue] = useState(editor.value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const latest = useRef(value);
  latest.current = value;

  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    if (keep) editor.commit(latest.current);
    closeEditor();
  };

  useEffect(() => {
    done.current = false;
    ref.current?.focus();
    ref.current?.select();
    // closed from outside (scrolled away, clicked elsewhere): keep what was typed
    return () => {
      if (!done.current && latest.current !== editor.value) {
        done.current = true;
        editor.commit(latest.current);
      }
    };
  }, [editor]);

  return (
    <textarea
      ref={ref}
      className="input tl-inline"
      aria-label={editor.label}
      rows={editor.multiline ? Math.min(4, value.split('\n').length) : 1}
      style={{ left: editor.x, top: editor.y, width: editor.width }}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        } else if (e.key === 'Enter' && !(editor.multiline && e.shiftKey) && !e.nativeEvent.isComposing) {
          e.preventDefault();
          finish(true);
        }
      }}
    />
  );
}

export function InlineText() {
  const editor = useTimelineUI((s) => s.editor);
  return editor ? <Field key={`${editor.label}:${editor.x}:${editor.y}`} editor={editor} /> : null;
}
