// The kinds of files an export can become.
import type { ExportFormat, ExportJob } from '@shared/types';

interface Format {
  /** Its name in the folder of the export. */
  file: string;
  type: string;
  /** What has to be made for it. */
  picture: boolean; sound: boolean;
  /** How much of the waiting each part is, roughly. */
  weight: { picture: number; sound: number; final: number };
}

export const FORMATS: Record<ExportFormat, Format> = {
  mp4: { file: 'video.mp4', type: 'video/mp4', picture: true, sound: true, weight: { picture: 0.94, sound: 0.03, final: 0.03 } },
  mp3: { file: 'sound.mp3', type: 'audio/mpeg', picture: false, sound: true, weight: { picture: 0, sound: 1, final: 0 } },
  wav: { file: 'sound.wav', type: 'audio/wav', picture: false, sound: true, weight: { picture: 0, sound: 1, final: 0 } },
  gif: { file: 'picture.gif', type: 'image/gif', picture: true, sound: false, weight: { picture: 0.7, sound: 0, final: 0.3 } },
};

export const formatOf = (job: Pick<ExportJob, 'options'>): ExportFormat => job.options.format ?? 'mp4';

/** Name for saving the finished file. */
export const downloadName = (job: Pick<ExportJob, 'options' | 'name'>, ending: string = formatOf(job)): string => `${job.options.name || job.name || 'Untitled'}.${ending}`;
