// `await confirmDialog({...})` asks the user before something that cannot be undone.
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { Modal } from './Modal.tsx';

export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirm?: string;
  cancel?: string | null;
  danger?: boolean;
  /** asked after a wait, not on a click: no button has the focus, so a stray key answers nothing */
  unprompted?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve(ok: boolean): void;
}

const useConfirm = create<{ pending: Pending | null }>()(() => ({ pending: null }));

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  useConfirm.getState().pending?.resolve(false);
  return new Promise((resolve) => useConfirm.setState({ pending: { ...options, resolve } }));
}

export function ConfirmHost() {
  const pending = useConfirm((s) => s.pending);
  if (!pending) return null;
  const done = (ok: boolean) => {
    useConfirm.setState({ pending: null });
    pending.resolve(ok);
  };
  return (
    <Modal
      title={pending.title}
      onClose={() => done(false)}
      width={420}
      className="confirm"
      footer={
        <>
          {pending.cancel !== null && (
            <button className="btn large" data-autofocus={(pending.danger && !pending.unprompted) || undefined} onClick={() => done(false)}>
              {pending.cancel ?? 'Cancel'}
            </button>
          )}
          {/* the choice that destroys something never has the focus: Enter or Space must not take it */}
          <button
            className={`btn large ${pending.danger ? 'destructive' : 'primary'}`}
            data-autofocus={(!pending.danger && !pending.unprompted) || undefined}
            onClick={() => done(true)}
          >
            {pending.confirm ?? 'OK'}
          </button>
        </>
      }
    >
      <div className="confirm-text">{pending.message}</div>
    </Modal>
  );
}
