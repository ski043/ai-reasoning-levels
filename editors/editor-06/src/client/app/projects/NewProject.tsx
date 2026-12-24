import { useState, type FormEvent } from 'react';
import { messageOf } from '../../state/api';
import { Button, Dialog, Field, TextField } from '../../ui';
import { closeDialog, type DialogPartProps } from '../dialog-state';
import { startProject } from '../route';
import { FormatPicker, FpsField, type Size } from '../settings/FormatPicker';
import css from '../settings/Settings.module.css';

const FORM = 'new-project';

export function NewProject({ open, onClose }: DialogPartProps) {
  const [name, setName] = useState(''), [size, setSize] = useState<Size>({ width: 1920, height: 1080 }), [fps, setFps] = useState(30);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await startProject({ name, ...size, fps }); closeDialog(); } catch (x) { setError(messageOf(x)); setBusy(false); }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
      dismissable={!busy}
      title="New project"
      footer={<><Button size="l" onClick={onClose}>Cancel</Button><Button size="l" variant="primary" type="submit" form={FORM} busy={busy}>Create project</Button></>}
    >
      <form id={FORM} className={css.form} onSubmit={create}>
        <Field label="Name" error={error}>{(ids) => <TextField {...ids} size="l" value={name} onChange={setName} placeholder="Untitled" maxLength={200} />}</Field>
        <Field label="Size"><FormatPicker value={size} onChange={setSize} /></Field>
        <FpsField value={fps} onChange={setFps} help={size.width === 1920 && size.height === 1080 && fps === 30 ? 'Not sure? Keep it: the first video you add sets size and frame rate to match.' : 'You can change size and frame rate at any time.'} />
      </form>
    </Dialog>
  );
}
