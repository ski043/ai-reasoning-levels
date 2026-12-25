// "Make a vertical version": the whole video, or only the part that is marked or selected, so
// that a Short is one step.
import { Film, Scissors, SquareDashedMousePointer } from 'lucide-react';
import { create } from 'zustand';
import { findItem, itemEnd } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { projectDuration } from '../../../../shared/timeline.ts';
import { Modal } from '../common/Modal.tsx';
import { aspectName, clock } from '../format.ts';

export interface Part {
  start: number;
  end: number;
}

interface Question {
  title: string;
  choices: { label: string; part: Part | 'whole'; length: number; icon: typeof Film }[];
  answer(part: Part | 'whole' | null): void;
}

const useQuestion = create<{ question: Question | null }>()(() => ({ question: null }));

/** what a copy could be made of besides the whole video: the marked range and the selection */
export function partsOnOffer(): { label: string; part: Part; icon: typeof Film }[] {
  const { project, inPoint, outPoint, selection } = useEditor.getState();
  if (!project) return [];
  const total = projectDuration(project);
  const out: { label: string; part: Part; icon: typeof Film }[] = [];
  const offer = (label: string, start: number, end: number, icon: typeof Film) => {
    const part = { start: Math.max(0, start), end: Math.min(total, end) };
    const whole = part.start < 0.05 && part.end > total - 0.05;
    if (whole || part.end - part.start < 0.2) return;
    if (!out.some((o) => Math.abs(o.part.start - part.start) < 0.05 && Math.abs(o.part.end - part.end) < 0.05)) out.push({ label, part, icon });
  };
  if (inPoint !== null || outPoint !== null) offer('Marked range', inPoint ?? 0, outPoint ?? total, Scissors);
  const picked = selection.map((id) => findItem(project, id)).filter((f) => !!f);
  if (picked.length) {
    offer('Selected part', Math.min(...picked.map((f) => f.item.start)), Math.max(...picked.map(itemEnd)), SquareDashedMousePointer);
  }
  return out;
}

/** Asks which part the copy is for. Null when the question was closed without an answer. */
export function askPart(width: number, height: number): Promise<Part | 'whole' | null> {
  const { project } = useEditor.getState();
  const parts = partsOnOffer();
  if (!project || !parts.length) return Promise.resolve('whole');
  useQuestion.getState().question?.answer(null);
  return new Promise((resolve) => {
    const kind = height > width ? 'vertical' : aspectName(width, height);
    useQuestion.setState({
      question: {
        title: `Make a ${kind} version`,
        choices: [
          { label: 'Whole video', part: 'whole', length: projectDuration(project), icon: Film },
          ...parts.map((p) => ({ label: p.label, part: p.part, length: p.part.end - p.part.start, icon: p.icon })),
        ],
        answer: (part) => {
          useQuestion.setState({ question: null });
          resolve(part);
        },
      },
    });
  });
}

export function VersionDialog() {
  const question = useQuestion((s) => s.question);
  if (!question) return null;
  return (
    <Modal title={question.title} className="version-dialog" onClose={() => question.answer(null)} width={420} footer={<button className="btn" onClick={() => question.answer(null)}>Cancel</button>}>
      <p>Which part should the copy have? This video stays as it is.</p>
      <div className="version-choices">
        {question.choices.map((c, i) => (
          // the marked part is what the user just chose on the timeline, so it is ready to confirm
          <button key={c.label} type="button" className="version-choice" data-autofocus={i === 1 ? true : undefined} onClick={() => question.answer(c.part)}>
            <c.icon size={16} />
            <strong>{c.label}</strong>
            <small>
              {c.part === 'whole' ? '' : `${clock(c.part.start)} to ${clock(c.part.end)} · `}
              {c.length < 60 ? `${Math.round(c.length)} s` : clock(c.length)}
            </small>
          </button>
        ))}
      </div>
    </Modal>
  );
}
