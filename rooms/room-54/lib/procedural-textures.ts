import * as THREE from "three";

export function createParquetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#2b1c12";
  ctx.fillRect(0, 0, 512, 512);

  const plankW = 64;
  const plankH = 16;
  for (let y = 0; y < 512; y += plankH) {
    const rowOffset = ((y / plankH) % 2) * (plankW / 2);
    for (let x = -plankW; x < 512 + plankW; x += plankW) {
      const shade = 28 + Math.floor(Math.random() * 18);
      ctx.fillStyle = `rgb(${shade + 22}, ${shade + 6}, ${Math.max(8, shade - 8)})`;
      ctx.fillRect(x + rowOffset + 1, y + 1, plankW - 2, plankH - 2);

      // Subtle wood grain lines
      ctx.strokeStyle = "rgba(18, 9, 4, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + rowOffset + 2, y + 5 + Math.random() * 6);
      ctx.lineTo(x + rowOffset + plankW - 2, y + 5 + Math.random() * 6);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createArtDecoWallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#101b2d";
  ctx.fillRect(0, 0, 256, 256);

  // Subtle gold Art Deco fan/chevron lines
  ctx.strokeStyle = "rgba(212, 175, 95, 0.16)";
  ctx.lineWidth = 1.5;

  const step = 64;
  for (let y = 0; y <= 256 + step; y += step) {
    for (let x = 0; x <= 256 + step; x += step) {
      for (let r = 12; r <= 32; r += 10) {
        ctx.beginPath();
        ctx.arc(x, y, r, Math.PI, 0);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMarbleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#e8e3d9";
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 18; i++) {
    ctx.strokeStyle =
      i % 3 === 0 ? "rgba(184, 154, 98, 0.22)" : "rgba(120, 120, 130, 0.16)";
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    let x = Math.random() * 256;
    let y = Math.random() * 256;
    ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += (Math.random() - 0.5) * 90;
      y += (Math.random() - 0.5) * 90;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBalconyTileTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#262b36";
  ctx.fillRect(0, 0, 256, 256);

  const size = 64;
  for (let y = 0; y < 256; y += size) {
    for (let x = 0; x < 256; x += size) {
      const v = 34 + Math.floor(Math.random() * 14);
      ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 12})`;
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyscraperTexture(seed: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#0b101d";
  ctx.fillRect(0, 0, 128, 256);

  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  for (let y = 8; y < 248; y += 12) {
    for (let x = 8; x < 120; x += 14) {
      const r = rand();
      if (r > 0.42) {
        if (r > 0.85) {
          ctx.fillStyle = "#ffd98a";
        } else if (r > 0.65) {
          ctx.fillStyle = "#ffeec2";
        } else {
          ctx.fillStyle = "#9ec5ff";
        }
        ctx.fillRect(x, y, 8, 7);
      } else {
        ctx.fillStyle = "#141d31";
        ctx.fillRect(x, y, 8, 7);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPlaqueTexture(
  line1: string,
  line2: string
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#1a140b";
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = "#d4af5f";
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 240, 112);

  ctx.fillStyle = "#f5d78e";
  ctx.font = "bold 30px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText(line1, 128, 56);

  ctx.fillStyle = "#d4af5f";
  ctx.font = "18px Georgia, serif";
  ctx.fillText(line2, 128, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface ClockTextureController {
  texture: THREE.CanvasTexture;
  update: (timeText: string, subtitle: string, celebrating: boolean) => void;
}

export function createClockTexture(): ClockTextureController {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const update = (
    timeText: string,
    subtitle: string,
    celebrating: boolean
  ) => {
    ctx.fillStyle = celebrating ? "#1c1208" : "#0b0f19";
    ctx.fillRect(0, 0, 512, 192);

    ctx.strokeStyle = celebrating ? "#ffd166" : "#c59d4a";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 176);

    ctx.fillStyle = celebrating ? "#ffe082" : "#ff9b42";
    ctx.font = "bold 74px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(timeText, 256, 86);

    ctx.fillStyle = celebrating ? "#fff3c4" : "#d9c298";
    ctx.font = "22px Georgia, serif";
    ctx.fillText(subtitle, 256, 148);

    texture.needsUpdate = true;
  };

  update("23:58:30", "New Year's Eve · Suite 54", false);

  return { texture, update };
}
