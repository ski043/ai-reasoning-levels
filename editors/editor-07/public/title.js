function paint(ctx, c, w, h) {
  const s = h * c.size,
    lines = c.text.split("\n"),
    step = s * 1.16;
  ctx.save();
  ctx.font = "bold " + s + "px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const width = Math.max(...lines.map((t) => ctx.measureText(t).width)),
    height = lines.length * step;
  ctx.translate(w * c.x, h * c.y);
  if (c.box) {
    ctx.fillStyle = c.box;
    ctx.fillRect(-width / 2 - s * 0.24, -height / 2, width + s * 0.48, height);
  }
  ctx.fillStyle = c.color;
  if (c.shadow) {
    ctx.shadowColor = "#000b";
    ctx.shadowBlur = s * 0.09;
    ctx.shadowOffsetY = s * 0.05;
  }
  lines.forEach((t, i) =>
    ctx.fillText(t, 0, (i - (lines.length - 1) / 2) * step + 0.035 * s),
  );
  ctx.restore();
  return [width + s * 0.48, height];
}
if (typeof module !== "undefined") module.exports = paint;
