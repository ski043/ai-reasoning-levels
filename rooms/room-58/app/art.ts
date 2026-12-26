import * as T from "three";
export function paint(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}
export function halo() {
  return paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "white");
    g.addColorStop(0.2, "#ffffff70");
    g.addColorStop(1, "#ffffff00");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}
export function sky(showMoon = true) {
  return paint(4096, 2048, (c) => {
    const g = c.createLinearGradient(0, 180, 0, 1140);
    ["#050925", "#11184b", "#443879", "#aa5698", "#ff9986"].forEach((v, i) =>
      g.addColorStop(i / 4, v),
    );
    c.fillStyle = g;
    c.fillRect(0, 0, 4096, 2048);
    for (let i = 0; i < 5000; i++) {
      const x = Math.random() * 4096,
        y = Math.random() * 1050,
        r = Math.random() ** 6 * 2 + 0.5;
      c.fillStyle = "rgba(255,244,223," + Math.random() + ")";
      c.fillRect(x, y, r, r);
      if (r > 2.4) {
        c.fillRect(x - 5, y + 1, 12, 0.8);
        c.fillRect(x + 1, y - 6, 0.8, 14);
      }
    }
    if (showMoon) {
      c.save();
      c.translate(2180, 721);
      const light = c.createRadialGradient(0, 0, 115, 0, 0, 448);
      light.addColorStop(0, "#ffab82aa");
      light.addColorStop(0.4, "#ff888841");
      light.addColorStop(1, "#ff9c7800");
      c.fillStyle = light;
      c.fillRect(-450, -450, 900, 900);
      c.beginPath();
      c.arc(0, 0, 134, 0, 7);
      c.clip();
      const moon = c.createLinearGradient(0, -134, 0, 134);
      moon.addColorStop(0, "#fffddd");
      moon.addColorStop(1, "#ffbc89");
      c.fillStyle = moon;
      c.fillRect(-140, -140, 280, 280);
      for (let i = 0; i < 1900; i++) {
        c.fillStyle = Math.random() < 0.5 ? "#fffedd12" : "#ff926309";
        c.beginPath();
        c.arc(
          Math.random() * 300 - 150,
          Math.random() * 300 - 150,
          Math.random() * 17,
          0,
          7,
        );
        c.fill();
      }
      c.restore();
    }
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * 4096,
        y = 740 + Math.random() * 350;
      for (let j = 0; j < 28; j++) {
        c.fillStyle = "#ffb39f0b";
        c.beginPath();
        c.ellipse(
          x + Math.random() * 240,
          y + Math.random() * 22,
          Math.random() * 138,
          Math.random() * 5,
          -0.04,
          0,
          7,
        );
        c.fill();
      }
    }
    for (let k = 0; k < 4; k++) {
      c.fillStyle = ["#905187", "#674783", "#3c3567", "#242248"][k];
      c.beginPath();
      for (let x = 0; x <= 4096; x += 5)
        c.lineTo(
          x,
          1050 +
            k * 44 +
            38 * Math.sin(x * 0.013 + k) +
            16 * Math.cos(x * 0.039) +
            Math.random() * 8,
        );
      c.lineTo(4096, 2048);
      c.lineTo(0, 2048);
      c.fill();
    }
  });
}
export function tower() {
  return paint(128, 512, (c) => {
    c.fillStyle = "#141634";
    c.fillRect(0, 0, 128, 512);
    for (let x = 4; x < 128; x += 10)
      for (let y = 2; y < 512; y += 10) {
        c.fillStyle =
          Math.random() < 0.48
            ? "#252449"
            : ["#ffa476", "#ffdb96", "#839ece", "#e87985"][
                Math.floor(Math.random() * 4)
              ];
        c.fillRect(x, y, 5, 5);
      }
  });
}
export function textile() {
  return paint(1024, 1024, (c) => {
    c.fillStyle = "#762739";
    c.fillRect(0, 0, 1024, 1024);
    c.strokeStyle = "#df995c";
    c.lineWidth = 3;
    for (const d of [10, 22, 55, 62, 100])
      c.strokeRect(d, d, 1024 - d * 2, 1024 - d * 2);
    c.translate(512, 512);
    for (let i = 0; i < 48; i++) {
      c.rotate(Math.PI / 24);
      c.beginPath();
      c.moveTo(0, 22);
      c.lineTo(60, 190);
      c.lineTo(0, 390);
      c.lineTo(-60, 190);
      c.closePath();
      c.stroke();
    }
    for (let i = 0; i < 90000; i++) {
      c.fillStyle = "#210c2740";
      c.fillRect(Math.random() * 1024 - 512, Math.random() * 1024 - 512, 3, 2);
    }
  });
}
