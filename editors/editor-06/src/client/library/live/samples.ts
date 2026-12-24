// Painted scenes that stand in for footage while there is none. They have sky, skin, greens and a strong red, so
// looks and effects can be judged on them.
type Ctx = CanvasRenderingContext2D;
export const SAMPLE_WIDTH = 640, SAMPLE_HEIGHT = 360;

function sky(c: Ctx, stops: [number, string][], h: number) {
  const g = c.createLinearGradient(0, 0, 0, h);
  for (const [at, color] of stops) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fillRect(0, 0, SAMPLE_WIDTH, h);
}
function trace(c: Ctx, points: readonly number[]) {
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i + 3 < points.length; i += 4) c.quadraticCurveTo(points[i], points[i + 1], points[i + 2], points[i + 3]);
  c.closePath();
}
function blob(c: Ctx, color: string, points: readonly number[]) {
  c.fillStyle = color;
  trace(c, points);
  c.fill();
}
function disc(c: Ctx, color: string, x: number, y: number, rx: number, ry = rx) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
  c.fill();
}

const JACKET = [152, 360, 146, 246, 214, 238, 284, 246, 282, 360] as const;

/** Somebody in a red jacket at the sea in the evening. */
function shore(c: Ctx) {
  sky(c, [[0, '#4f8fc0'], [0.55, '#bcd3d6'], [1, '#f6cf9f']], 215);
  disc(c, '#fff0cf', 470, 150, 26);
  blob(c, '#7d93a8', [0, 215, 70, 140, 160, 175, 260, 120, 350, 190, 430, 160, 520, 205, 600, 190, 640, 215]);
  blob(c, '#4f6a6b', [0, 215, 40, 175, 130, 200, 220, 185, 300, 215]);
  const sea = c.createLinearGradient(0, 215, 0, 360);
  sea.addColorStop(0, '#d9c19c'); sea.addColorStop(0.35, '#5d93a6'); sea.addColorStop(1, '#214a5e');
  c.fillStyle = sea;
  c.fillRect(0, 215, SAMPLE_WIDTH, 145);
  c.fillStyle = 'rgb(255 240 207 / 0.75)';
  for (let i = 0; i < 12; i++) c.fillRect(470 - 34 + 9 * Math.sin(i * 2.4) + i * 1.5, 221 + i * 9, 64 - i * 3.4, 2.4);
  blob(c, '#c9a878', [0, 360, 0, 322, 120, 318, 300, 316, 430, 360]);
  blob(c, '#7c9a4c', [0, 360, 10, 300, 60, 330, 90, 345, 110, 360]);
  blob(c, '#c8322f', JACKET);
  c.fillStyle = '#9c2325';
  c.fillRect(213, 250, 4, 110);
  c.fillStyle = '#d79b76';
  c.fillRect(201, 214, 28, 34);
  disc(c, '#e6ad86', 215, 190, 30, 36);
  blob(c, '#3a2620', [183, 196, 178, 146, 216, 146, 256, 146, 248, 198, 246, 176, 226, 170, 204, 172, 190, 176]);
}

/** The same person close up, with hair, knitting and leaves: detail that fine effects need to be seen at all. */
function portrait(c: Ctx) {
  c.save();
  c.translate(SAMPLE_WIDTH / 2, SAMPLE_HEIGHT / 2);
  c.scale(1.75, 1.75);
  c.translate(-250, -212);
  shore(c);
  c.save();
  trace(c, JACKET);
  c.clip();
  c.lineWidth = 1.6;
  c.strokeStyle = '#8f1d1f';
  for (let y = 256; y < 360; y += 8) for (let x = 144; x < 288; x += 8) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + 4, y + 5); c.lineTo(x + 8, y); c.stroke(); }
  c.restore();
  c.strokeStyle = '#6b4a3d';
  c.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(214, 149); c.quadraticCurveTo(188 + i * 7, 158, 186 + i * 7.6, 174); c.stroke(); }
  disc(c, '#3a2620', 204, 190, 3, 3.6);
  disc(c, '#3a2620', 227, 190, 3, 3.6);
  c.strokeStyle = '#9c4a3c';
  c.lineWidth = 2;
  c.beginPath(); c.moveTo(206, 206); c.quadraticCurveTo(215, 213, 225, 206); c.stroke();
  for (let i = 0; i < 26; i++) { c.save(); c.translate(346 + (i % 6) * 15 + 5 * Math.sin(i * 9), 244 + Math.floor(i / 6) * 17); c.rotate(i * 1.9); disc(c, i % 3 ? '#5f8a45' : '#8fb05c', 0, 0, 10, 4.5); c.restore(); }
  c.restore();
}

/** A tent under trees. */
function forest(c: Ctx) {
  sky(c, [[0, '#dfe9c6'], [1, '#9dbb86']], 250);
  disc(c, '#fbf6d4', 420, 80, 70);
  for (const [x, h, color] of [[60, 210, '#7fa07a'], [150, 180, '#86a884'], [330, 190, '#7fa07a'], [540, 205, '#86a884'], [610, 180, '#7fa07a']] as const) tree(c, x, 262, h, color);
  blob(c, '#6d8f45', [0, 262, 160, 236, 320, 256, 480, 236, 640, 254, 640, 300, 640, 360, 300, 360, 0, 360]);
  for (const [x, h, color] of [[-6, 330, '#234d3b'], [96, 260, '#2f6148'], [566, 300, '#2a5742'], [650, 340, '#1f4635']] as const) tree(c, x, 316, h, color);
  blob(c, '#c9b07a', [250, 360, 300, 300, 330, 284, 372, 306, 440, 360]);
  c.fillStyle = '#f2a33a'; c.beginPath(); c.moveTo(228, 312); c.lineTo(330, 196); c.lineTo(356, 312); c.fill();
  c.fillStyle = '#d97f22'; c.beginPath(); c.moveTo(330, 196); c.lineTo(452, 306); c.lineTo(356, 312); c.fill();
  c.fillStyle = '#5b3417'; c.beginPath(); c.moveTo(326, 214); c.lineTo(346, 312); c.lineTo(288, 312); c.fill();
  disc(c, '#3f74b5', 492, 306, 20, 24);
  disc(c, '#2f5a92', 492, 316, 20, 14);
}
function tree(c: Ctx, x: number, ground: number, h: number, color: string) {
  c.fillStyle = color;
  for (let i = 0; i < 4; i++) {
    const top = ground - h + (i * h) / 5, w = h * (0.13 + i * 0.055);
    c.beginPath(); c.moveTo(x, top); c.lineTo(x + w, top + h * 0.32); c.lineTo(x - w, top + h * 0.32); c.fill();
  }
  c.fillRect(x - h * 0.02, ground - h * 0.12, h * 0.04, h * 0.14);
}

const SCENES = { shore, forest, portrait };
export type SampleName = keyof typeof SCENES;

export function paintSample(which: SampleName): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_WIDTH;
  canvas.height = SAMPLE_HEIGHT;
  SCENES[which](canvas.getContext('2d')!);
  return canvas;
}
