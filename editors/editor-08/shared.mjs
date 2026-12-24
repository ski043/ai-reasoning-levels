export const lengthOf = (c) =>
  c.end != null ? c.end - c.start : (c.out - c.in) / (c.speed ?? 1);
export const endOf = (c) => c.start + lengthOf(c);
export const items = (p) => [
  ...p.clips,
  ...(p.overlays || []),
  ...p.audio,
  ...p.titles,
];
export const duration = (p) => Math.max(0, ...items(p).map(endOf));
export function title(ctx, t, w, h) {
  const s = t.size * h,
    lines = t.text.split("\n");
  ctx.save();
  ctx.translate(w * t.x, h * t.y);
  ctx.font =
    (t.bold === false ? "" : "bold ") + s + "px " + (t.font || "Arial");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => {
    const y = (i - (lines.length - 1) / 2) * s * 1.17,
      a = ctx.measureText(l).width;
    if (t.box) {
      ctx.fillStyle = t.box;
      ctx.fillRect(-a / 2 - s * 0.2, y - s * 0.58, a + s * 0.4, s * 1.16);
    }
    if (t.stroke) {
      ctx.strokeStyle = "#000";
      ctx.lineWidth = s * 0.09;
      ctx.lineJoin = "round";
      ctx.strokeText(l, 0, y);
    }
    ctx.fillStyle = t.color;
    ctx.fillText(l, 0, y);
  });
  ctx.restore();
}
