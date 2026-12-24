import type { MediaItem, Project } from '../../../shared/model/types.ts';
import { Finder } from '../../../shared/render/follow.ts';
import { compileProject } from '../../../shared/timeline/compile.ts';
import { store } from '../state/editor.ts';
import { flatZoom } from './index.ts';
import { correctionOf } from './steady.ts';

let made: { doc: Project; media: ReadonlyMap<string, MediaItem>; finder: Finder } | null = null;

/** Knows on the page where followed things are, for handles and for what is tied to them. The preview has one of its own. */
export function finderOf(doc: Project = store.get().doc): Finder {
  const { media } = store.get();
  if (made?.doc !== doc || made.media !== media) made = { doc, media, finder: new Finder(compileProject(doc, (id) => media.get(id)), doc.width, doc.height, correctionOf) };
  made.finder.flat = flatZoom();
  return made.finder;
}
