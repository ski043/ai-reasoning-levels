import { useState, type FormEvent } from 'react';
import type { Project } from '@shared/types';
import { FIT_MODES, isEmptyProject, reframe, setFps, setProject, setProjectSize, type ReframeMode } from '../../edit/ops';
import { commit, getProject } from '../../state/store';
import { Button, ColorField, Dialog, Field, Segmented, TextField } from '../../ui';
import type { DialogPartProps } from '../dialog-state';
import { FormatPicker, FpsField, type Size } from './FormatPicker';
import css from './Settings.module.css';

const FORM = 'project-settings', BLACK = '#000000';
type Fitting = ReframeMode | 'keep';
const FITTING: { value: Fitting; label: string; help: string }[] = [{ value: 'keep', label: 'Keep as it is', help: 'Every clip keeps its settings, so some may no longer fill the picture.' }, ...FIT_MODES];

export function ProjectSettings(props: DialogPartProps) {
  const [p] = useState(getProject);
  return p && <Form {...props} project={p} />;
}

/** Everything is applied together with "Done", as one step that can be undone. */
function Form({ open, onClose, project: p }: DialogPartProps & { project: Project }) {
  const [name, setName] = useState(p.name), [size, setSize] = useState<Size>({ width: p.width, height: p.height }), [fps, setRate] = useState(p.fps);
  const [background, setBackground] = useState(p.background ?? BLACK), [fitting, setFitting] = useState<Fitting>('fill');
  const resized = size.width !== p.width || size.height !== p.height, empty = isEmptyProject(p);
  const save = (e: FormEvent) => {
    e.preventDefault();
    commit('Change project settings', (now, ctx) => {
      let next = setProject(now, { name: name.trim() || now.name, background: background === BLACK && !now.background ? undefined : background });
      if (resized) next = fitting === 'keep' || empty ? setProjectSize(next, size.width, size.height, ctx.media) : reframe(next, size.width, size.height, ctx.media, fitting);
      return setFps(next, ctx, fps);
    });
    onClose();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
      title="Project settings"
      footer={<><Button size="l" onClick={onClose}>Cancel</Button><Button size="l" variant="primary" type="submit" form={FORM}>Done</Button></>}
    >
      <form id={FORM} className={css.form} onSubmit={save}>
        <Field label="Name">{(ids) => <TextField {...ids} size="l" value={name} onChange={setName} maxLength={200} />}</Field>
        <Field label="Size"><FormatPicker value={size} onChange={setSize} /></Field>
        {resized && !empty && (
          <Field label="What happens with your clips" help={FITTING.find((f) => f.value === fitting)!.help}>
            <Segmented size="m" wide value={fitting} options={FITTING} onChange={setFitting} />
          </Field>
        )}
        <div className={css.pair}>
          <FpsField value={fps} onChange={setRate} help={fps !== p.fps && !empty ? 'Cuts move to the nearest new frame.' : undefined} />
          <Field label="Background" help="Behind clips that do not fill the picture, and in gaps."><ColorField className={css.colour} value={background} onChange={setBackground} /></Field>
        </div>
      </form>
    </Dialog>
  );
}
