// What every drawing step knows about the frame it works on.
import type { CompiledProject } from '../timing';
import type { RenderEnv } from './env';
import type { Matrix } from './matrix';

export interface Frame {
  env: RenderEnv;
  cp: CompiledProject;
  /** Output frame number. */
  n: number;
  /** Counts calls of renderFrame. */
  serial: number;
  /** Project size. */
  W: number; H: number;
  /** Size of the target in pixels. */
  w: number; h: number;
  /** Project pixels to target pixels. */
  base: Matrix;
}
