import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { bedTexture, dressBed, patch } from "./bed-fabrics";

const { PI, sin, cos, max, abs, pow } = Math;

function paint(size: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d", { willReadFrequently: true })!);
  return bedTexture(canvas);
}

function walnutGrain() {
  return paint(256, (c) => {
    const image = c.createImageData(256, 256);
    for (let x = 0; x < 256; x++) {
      for (let y = 0; y < 256; y++) {
        const a = (x * PI) / 128;
        const q = y + 4 * sin(a * 0.91 + y * 0.08) + 2.1 * sin(2 * a - y * 0.035);
        const grain =
          1 +
          0.065 * sin(0.2 * q) +
          0.047 * sin(0.65 * q) +
          0.09 * sin(3.7 * q) +
          0.08 * sin(q * 0.047) -
          0.21 * pow(abs(sin(0.33 * q + sin(q * 0.15))), 32);
        const i = (y * 256 + x) * 4;
        image.data[i] = 132 * grain;
        image.data[i + 1] = 69 * grain;
        image.data[i + 2] = 41 * grain;
        image.data[i + 3] = 255;
      }
    }
    c.putImageData(image, 0, 0);
  });
}

function clockFace() {
  return paint(256, (c) => {
    c.fillStyle = "#ffe6b9";
    c.fillRect(0, 0, 256, 256);
    c.translate(128, 128);
    c.fillStyle = "#4e2917";
    for (let i = 0; i < 60; i++) {
      c.rotate(PI / 30);
      c.fillRect(-1, -118, 2, 5);
      if (i % 5 === 4) c.fillRect(-4, -108, 8, 18);
    }
    c.rotate(-0.036);
    c.fillRect(-5, -68, 10, 80);
    c.rotate(-0.31);
    c.fillRect(-3, -98, 6, 110);
    c.beginPath();
    c.arc(0, 0, 8, 0, PI * 2);
    c.fill();
  });
}

export function createBed(parent: T.Group): (lit: boolean) => void {
  function solid(color: number, metalness = 0, roughness = 0.72) {
    return new T.MeshStandardMaterial({ color, metalness, roughness });
  }
  const walnut = new T.MeshStandardMaterial({ map: walnutGrain(), roughness: 0.61 });
  const dark = solid(0x412219);
  const brass = solid(0xedb65d, 0.43, 0.31);
  const patina = solid(0x995326, 0.36, 0.37);
  const velvet = new T.MeshStandardMaterial({ color: 0x164838, vertexColors: true });
  const pine = solid(0x174339, 0.05, 0.42);
  const ivory = solid(0xffeccf);
  const leather = solid(0x811b1c);
  const shade = new T.MeshBasicMaterial({ color: 0xffe6b0, vertexColors: true, side: T.DoubleSide });
  const diffuser = new T.MeshBasicMaterial({ color: 0xfff4c9 });

  function mesh<TGeom extends T.BufferGeometry>(
    g: TGeom,
    material: T.Material,
    x: number,
    y: number,
    z: number,
    group: T.Object3D = parent,
  ) {
    const obj = new T.Mesh(g, material);
    obj.position.set(x, y, z);
    group.add(obj);
    return obj;
  }
  function box(
    material: T.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    radius = 0,
    group: T.Object3D = parent,
  ) {
    return mesh(
      radius ? new RoundedBoxGeometry(w, h, d, radius >= 0.025 ? 2 : 1, radius) : new T.BoxGeometry(w, h, d),
      material,
      x,
      y,
      z,
      group,
    );
  }
  function cylinder(
    mat: T.Material,
    r: number,
    h: number,
    x: number,
    y: number,
    z: number,
    bottom = r,
    group: T.Object3D = parent,
  ) {
    return mesh(new T.CylinderGeometry(r, bottom, h, r >= 0.09 ? 24 : 12), mat, x, y, z, group);
  }

  // Radial light falloff for lamp halos, pools of light, and grounding shadows.
  const falloff = paint(128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "white");
    g.addColorStop(0.22, "#ffffffac");
    g.addColorStop(0.5, "#ffffff45");
    g.addColorStop(1, "#ffffff00");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const casts = new T.MeshBasicMaterial({
    map: falloff,
    color: 0xffac4a,
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const glow = new T.SpriteMaterial({
    map: falloff,
    color: 0xffb64a,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const shadow = new T.MeshBasicMaterial({
    map: falloff,
    color: 0x160804,
    transparent: true,
    depthWrite: false,
  });
  const shadowPlane = (w: number, d: number, x: number, y: number, z: number) => {
    mesh(new T.PlaneGeometry(w, d), shadow, x, y, z).rotation.x = -PI / 2;
  };
  const underBed = shadow.clone();
  underBed.map = paint(128, (c) => {
    const pixels = c.createImageData(128, 128);
    for (let i = 0; i < 128 * 128; i++) {
      const d = max(abs((i % 128) - 64), abs(Math.floor(i / 128) - 64));
      const alpha = Math.exp(-pow(max(0, d - 40) / 11, 2));
      pixels.data[i * 4 + 3] = alpha * 209;
    }
    c.putImageData(pixels, 0, 0);
  });
  mesh(new T.PlaneGeometry(4.16, 3.68), underBed, 0, 0.031, 1.39).rotation.x = -PI / 2;

  // Stepped frame and diamond button tufting.
  box(dark, 3.41, 1.78, 0.114, 0, 0.89, 0.058, 0.05);
  box(walnut, 3.362, 1.71, 0.064, 0, 0.896, 0.12, 0.025);
  box(brass, 3.237, 1.23, 0.036, 0, 1.075, 0.157, 0.016);
  box(pine, 3.202, 1.201, 0.051, 0, 1.075, 0.172, 0.018);
  patch(parent, velvet, 110, 34, (u, v) => {
    const x = (u - 0.5) * 3.164,
      y = 0.499 + v * 1.15;
    const a = x / 0.276,
      b = (y - 1.04) / 0.23;
    const d1 = sin(((a + b) * PI) / 2),
      d2 = sin(((a - b) * PI) / 2);
    const edge = pow(sin(u * PI) * sin(v * PI), 0.15);
    const loft = pow(abs(d1 * d2), 0.39) * edge;
    const fold = 0.019 * max(0, 1 - d1 * d1 - d2 * d2);
    return [new T.Vector3(x, y, 0.219 + 0.068 * loft - fold), u, v, 0.45 + 0.69 * loft];
  });
  const button = new T.SphereGeometry(0.024, 10, 6);
  for (let i = -5; i <= 5; i++) {
    for (let j = -1; j <= 2; j++) {
      if ((i + j) % 2 === 0) mesh(button, brass, i * 0.276, 1.04 + j * 0.23, 0.227);
    }
  }

  box(dark, 2.66, 0.21, 2.31, 0, 0.123, 1.403, 0.045);
  box(brass, 2.73, 0.025, 2.42, 0, 0.213, 1.381, 0.009);
  box(walnut, 2.86, 0.223, 2.488, 0, 0.329, 1.372, 0.049);
  box(ivory, 2.868, 0.28, 2.366, 0, 0.562, 1.457, 0.085);
  dressBed(parent);

  for (const sign of [-1, 1]) {
    const x = 2.09 * sign;
    shadowPlane(1.6, 1.6, x, 0.012, 0.452);
    for (const dx of [-0.293, 0.293]) {
      for (const z of [0.169, 0.632]) {
        cylinder(patina, 0.038, 0.124, x + dx, 0.063, z, 0.024);
        cylinder(brass, 0.026, 0.034, x + dx, 0.018, z);
      }
    }
    box(dark, 0.745, 0.499, 0.644, x, 0.371, 0.406, 0.027);
    for (const y of [0.26, 0.503]) {
      box(walnut, 0.71, 0.219, 0.045, x, y, 0.731, 0.016);
      for (const dx of [-0.079, 0.079]) {
        cylinder(patina, 0.017, 0.05, x + dx, y, 0.769).rotation.x = PI / 2;
      }
      cylinder(brass, 0.0135, 0.202, x, y, 0.79).rotation.z = PI / 2;
    }
    box(brass, 0.763, 0.022, 0.66, x, 0.625, 0.408, 0.008);
    box(walnut, 0.822, 0.068, 0.718, x, 0.668, 0.413, 0.024);

    // Glazed ceramic lamp with a pleated silk shade.
    const lx = x + sign * 0.058,
      z = 0.345;
    mesh(new T.PlaneGeometry(1.74, 1.98), casts, lx, 1.415, 0.012);
    mesh(new T.PlaneGeometry(0.71, 0.71), casts, lx, 0.705, 0.406).rotation.x = -PI / 2;
    shadowPlane(0.576, 0.535, lx, 0.709, z);
    cylinder(patina, 0.17, 0.034, lx, 0.719, z);
    cylinder(brass, 0.157, 0.032, lx, 0.746, z, 0.169);
    cylinder(pine, 0.145, 0.067, lx, 0.791, z, 0.12);
    cylinder(pine, 0.082, 0.179, lx, 0.913, z, 0.146);
    cylinder(brass, 0.086, 0.031, lx, 1.007, z, 0.09);
    cylinder(patina, 0.028, 0.273, lx, 1.144, z);
    cylinder(brass, 0.055, 0.076, lx, 1.195, z, 0.035);
    cylinder(brass, 0.317, 0.015, lx, 1.239, z);
    cylinder(diffuser, 0.305, 0.023, lx, 1.231, z);
    cylinder(brass, 0.201, 0.015, lx, 1.652, z);
    cylinder(diffuser, 0.189, 0.018, lx, 1.654, z);
    patch(parent, shade, 96, 8, (u, v) => {
      const a = u * 2 * PI;
      const pleat = Math.round(96 * u) % 2;
      const r = 0.315 - 0.117 * v - pleat * 0.009;
      const light = (0.88 + 0.49 * sin((0.1 + 0.82 * v) * PI)) * (1 - 0.22 * pleat);
      return [new T.Vector3(lx + r * sin(a), 1.236 + v * 0.42, z + r * cos(a)), u, v, light];
    });
    const halo = new T.Sprite(glow);
    halo.position.set(lx, 1.442, z);
    halo.scale.setScalar(1.51);
    parent.add(halo);

    if (sign < 0) {
      const alarm = new T.Group();
      alarm.position.set(x + 0.155, 0.704, 0.62);
      alarm.rotation.y = 0.22;
      parent.add(alarm);
      shadowPlane(0.44, 0.19, x + 0.16, 0.711, 0.622);
      cylinder(brass, 0.124, 0.09, 0, 0.134, 0, 0.124, alarm).rotation.x = PI / 2;
      mesh(new T.CircleGeometry(0.108, 32), new T.MeshBasicMaterial({ map: clockFace() }), 0, 0.134, 0.046, alarm);
      for (const dx of [-1, 1])
        cylinder(patina, 0.012, 0.059, dx * 0.071, 0.032, 0, 0.015, alarm).rotation.z = dx * 0.45;
    } else {
      for (let j = 0; j < 2; j++) {
        const book = new T.Group();
        book.position.set(x - 0.118, 0.704 + j * 0.054, 0.62);
        book.rotation.y = -0.12 + 0.23 * j;
        parent.add(book);
        box(ivory, 0.275, 0.041, 0.184, 0, 0.027, 0, 0, book);
        for (const y of [0.004, 0.05]) box(j ? pine : leather, 0.288, 0.008, 0.197, 0, y, 0, 0, book);
        box(j ? pine : leather, 0.288, 0.052, 0.016, 0, 0.027, 0.094, 0.007, book);
        box(brass, 0.1, 0.007, 0.006, 0, 0.027, 0.101, 0, book);
      }
    }
  }
  const fill = new T.PointLight(0xffba70, 2.7, 3.8, 1.7);
  fill.position.set(0, 2.05, 1.04);
  parent.add(fill);
  return (lit: boolean) => {
    fill.intensity = lit ? 2.7 : 0;
    casts.opacity = lit ? 0.66 : 0;
    glow.opacity = lit ? 0.38 : 0;
    shade.color.setHex(lit ? 0xffe6b0 : 0x645c53);
    diffuser.color.setHex(lit ? 0xfff4c9 : 0x534d49);
  };
}
