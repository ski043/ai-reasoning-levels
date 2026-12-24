import { version } from '../../../../package.json';
import { Button, Dialog, Logo } from '../../ui';
import { openDialog, type DialogPartProps } from '../dialog-state';
import css from './Help.module.css';

export function About({ open, onClose }: DialogPartProps) {
  return (
    <Dialog open={open} onOpenChange={onClose} title="About Rushes" size="s" footer={<><Button size="l" onClick={() => openDialog('help')}>How Rushes works</Button><Button size="l" onClick={onClose}>Close</Button></>}>
      <div className={css.about}>
        <Logo size={44} />
        <div>
          <p className={css.version}>Version {version}</p>
          <p>Rushes are the raw takes of a shooting day. This is the place where they become a video.</p>
        </div>
      </div>
      <p className={css.small}>Everything runs on your own server: your files, your projects and the export. Nothing is sent anywhere else. Files are read and written by FFmpeg; the fonts and icons are free ones, their licences come with the program.</p>
    </Dialog>
  );
}
