import { X } from 'lucide-react';
import type { Upload } from '../../state/store';
import { cancelUpload } from '../../state/uploads';
import { cx, FileName, IconButton, ProgressRing } from '../../ui';
import { fileSize } from '../../app/words';
import type { Layout } from './list';
import css from './UploadTile.module.css';

/** A file on its way into the library. One that does not make it is told about in the tray in the corner. */
export function UploadTile({ upload: u, layout }: { upload: Upload; layout: Layout }) {
  const part = u.status === 'uploading' && u.size ? u.loaded / u.size : null;
  const text = u.status === 'queued' ? 'Waiting' : u.status === 'uploading' ? `${fileSize(u.loaded)} of ${fileSize(u.size)}` : 'Looking into it';
  return (
    <div className={cx(css.tile, css[layout])} role="group" aria-label={u.name}>
      <div className={css.picture}>{u.status !== 'queued' && <ProgressRing value={part} label={`Importing ${u.name}`} size={22} />}</div>
      <div className={css.words} title={u.name}>
        <FileName name={u.name} className={css.name} />
        <span className={css.state}>{text}</span>
      </div>
      <div className={css.buttons}><IconButton icon={X} size="s" variant="solid" label={`Cancel ${u.name}`} onClick={() => cancelUpload(u.id)} /></div>
    </div>
  );
}
