import { useEffect, useState } from 'react';
import type { Project } from '@shared/types';
import { getMedia, useEditor } from '../../state/store';
import { loadWaveform } from '../../timeline/peaks';
import type { Range } from './checks';
import { estimateLoudness, soundFiles } from './loudness';

/** Loudness of the finished video in LUFS, null when it is silent, undefined while that is not known. */
export function useLoudness(p: Project, range: Range | undefined): number | null | undefined {
  const [found, setFound] = useState<{ project: Project; range: Range | undefined; lufs: number | null } | null>(null);
  // Goes up when the sound of a file has been analysed.
  const known = useEditor((s) => Object.values(s.media).filter((m) => m.derived.audio === 'ready').length);
  useEffect(() => {
    let current = true;
    void (async () => {
      const ids = soundFiles(p, getMedia);
      if (ids.some((id) => getMedia(id)?.derived.audio === 'pending')) return;
      const waves = await Promise.all(ids.map((id) => loadWaveform(id)));
      if (!current) return;
      const peaks = new Map(ids.flatMap((id, i) => (waves[i] ? [[id, waves[i].raw] as const] : [])));
      // A missing waveform would make everything look quieter than it is.
      if (peaks.size === ids.length) setFound({ project: p, range, lufs: estimateLoudness(p, getMedia, peaks, range) });
    })();
    return () => { current = false; };
  }, [p, range, known]);
  return found?.project === p && found.range === range ? found.lufs : undefined;
}
