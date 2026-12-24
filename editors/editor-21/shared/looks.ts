// One-click looks. Each is a small set of numbers applied by the same shader in preview and export.

export interface Look {
  id: string;
  name: string;
  /** Row-major 3x3 colour matrix. */
  matrix: [number, number, number, number, number, number, number, number, number];
  offset: [number, number, number];
  saturation: number;
  contrast: number;
  /** Colour added to dark parts. */
  shadows: [number, number, number];
  /** Colour added to bright parts. */
  highlights: [number, number, number];
  /** Lifts black, 0..1. */
  lift: number;
}

const I: Look['matrix'] = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const MONO: Look['matrix'] = [0.299, 0.587, 0.114, 0.299, 0.587, 0.114, 0.299, 0.587, 0.114];

function look(id: string, name: string, o: Partial<Look>): Look {
  return {
    id,
    name,
    matrix: I,
    offset: [0, 0, 0],
    saturation: 1,
    contrast: 1,
    shadows: [0, 0, 0],
    highlights: [0, 0, 0],
    lift: 0,
    ...o,
  };
}

export const LOOKS: Look[] = [
  look('vivid', 'Punch', { saturation: 1.35, contrast: 1.12 }),
  look('warm', 'Sunday', { offset: [0.035, 0.01, -0.035], saturation: 1.08 }),
  look('cool', 'Glacier', { offset: [-0.035, 0.005, 0.045], contrast: 1.05 }),
  look('tealorange', 'Blockbuster', {
    shadows: [-0.09, 0.02, 0.1],
    highlights: [0.09, 0.02, -0.08],
    contrast: 1.12,
    saturation: 1.05,
  }),
  look('golden', 'Golden hour', { highlights: [0.12, 0.06, -0.06], offset: [0.02, 0.005, -0.02], saturation: 1.12 }),
  look('vintage', 'Old postcard', {
    matrix: [0.9, 0.1, 0.0, 0.05, 0.9, 0.05, 0.05, 0.1, 0.8],
    saturation: 0.82,
    contrast: 0.92,
    highlights: [0.08, 0.05, -0.05],
    lift: 0.12,
  }),
  look('faded', 'Matte', { saturation: 0.85, contrast: 0.9, lift: 0.18, shadows: [0.0, 0.01, 0.04] }),
  look('crisp', 'Clean', { contrast: 1.18, saturation: 1.1, offset: [0.012, 0.012, 0.012] }),
  look('dream', 'Soft pink', { highlights: [0.08, -0.01, 0.07], shadows: [0.05, 0.0, 0.07], contrast: 0.95, lift: 0.08 }),
  look('forest', 'Deep green', { shadows: [-0.05, 0.05, 0.0], highlights: [0.03, 0.02, -0.05], saturation: 0.92, contrast: 1.08 }),
  look('neon', 'Night drive', { shadows: [0.04, -0.04, 0.14], highlights: [0.08, -0.04, 0.06], saturation: 1.3, contrast: 1.15 }),
  look('bleach', 'Silver skip', { saturation: 0.45, contrast: 1.3 }),
  look('mono', 'Black & white', { matrix: MONO }),
  look('noir', 'Noir', { matrix: MONO, contrast: 1.45, offset: [-0.03, -0.03, -0.03] }),
  look('sepia', 'Sepia', {
    matrix: [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131],
    contrast: 0.95,
  }),
];

export function findLook(id: string | undefined | null): Look | undefined {
  return id ? LOOKS.find((l) => l.id === id) : undefined;
}
