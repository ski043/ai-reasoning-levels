/** Loads the world made by the scripts in /art. */
import { texture, type Texture } from "./gl";

export type Material = { name: string; surface: string; relief: number; rough: number; metal?: number; sheen?: number; sparkle?: number; kind?: string };
export type Chunk = { layer: "solid" | "glass" | "doll"; zone: string; fine: boolean; tree: number; first: number; count: number; coarse?: [first: number, count: number]; center: number[]; radius: number };
export type Bone = { name: string; pivot: number[]; free?: boolean; balloon?: boolean; low?: number[]; high?: number[] };
export type About = {
  vertices: number;
  indices: number;
  blocks: Record<string, number>;
  origin: number[];
  extent: number[];
  uvRepeats: number;
  materials: Material[];
  chunks: Chunk[];
  bones: Bone[];
  lights: Record<"lamps" | "candles" | "fire" | "lanterns" | "post", number[][]>;
};
export type Assets = {
  about: About;
  world: WebGLVertexArrayObject;
  surfaces: { color: Texture; relief: Texture; layers: Map<string, number> };
  light: { lamps: Texture; glow: Texture; rest: Texture; scales: Record<string, number[]> };
  mural: Texture;
};

const FOLDER = "/world";

async function get(file: string) {
  const answer = await fetch(`${FOLDER}/${file}`);
  if (!answer.ok) throw new Error(`Could not load ${file} (${answer.status})`);
  return answer;
}

/** Undoes the packing of art/pack.py: byte planes of differences, column by column. */
async function unpack(about: About) {
  const stream = (await get("world.bin")).body!.pipeThrough(new DecompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  const read = (at: number, rows: number, columns: number, width: 1 | 2 | 4) => {
    const out = width === 1 ? new Uint8Array(rows * columns) : width === 2 ? new Uint16Array(rows * columns) : new Uint32Array(rows * columns);
    for (let c = 0; c < columns; c++) {
      const start = at + c * rows * width;
      let value = 0;
      for (let r = 0; r < rows; r++) {
        let change = bytes[start + r];
        if (width > 1) change |= bytes[start + rows + r] << 8;
        if (width > 2) change |= (bytes[start + rows * 2 + r] << 16) | (bytes[start + rows * 3 + r] << 24);
        value = (value + change) | 0;
        out[r * columns + c] = value;
      }
    }
    return out;
  };
  const { vertices, indices, blocks } = about;
  return {
    position: read(blocks.position, vertices, 4, 2),
    normal: new Int8Array(read(blocks.normal, vertices, 4, 1).buffer),
    tint: read(blocks.tint, vertices, 4, 1),
    uv: read(blocks.uv, vertices, 2, 2),
    light: read(blocks.light, vertices, 2, 2),
    index: read(blocks.index, indices, 1, 4),
  };
}

export async function load(gl: WebGL2RenderingContext, detail: number, progress: (share: number) => void): Promise<Assets> {
  const about: About = await (await get("world.json")).json();
  const scales: Record<string, number[]> = await (await get("light.json")).json();
  const names = [...new Set(about.materials.map((m) => m.surface))];
  const filter = detail < 1 ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR;
  let done = 0;
  const total = names.length * 2 + 5;
  const step = <T>(value: T) => (progress(++done / total), value);

  const picture = async (file: string, flip: boolean, scale: number) => {
    const blob = await (await get(file)).blob();
    const options: ImageBitmapOptions = { premultiplyAlpha: "none", colorSpaceConversion: "none", imageOrientation: flip ? "flipY" : "from-image" };
    const whole = await createImageBitmap(blob, options);
    if (scale === 1) return whole;
    const small = await createImageBitmap(whole, { resizeWidth: whole.width * scale, resizeHeight: whole.height * scale, resizeQuality: "high", premultiplyAlpha: "none", colorSpaceConversion: "none" });
    whole.close();
    return small;
  };

  const flat = async (file: string, flip: boolean, format: number, scale: number, settings: Parameters<typeof texture>[2]) => {
    const image = await picture(file, flip, scale);
    const made = texture(gl, gl.TEXTURE_2D, { min: filter, ...settings });
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(image.width, image.height))) + 1, format, image.width, image.height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    image.close();
    return step(made);
  };

  const stack = async (kind: "color" | "relief", format: number) => {
    const size = detail < 1 ? 512 : 1024;
    const made = texture(gl, gl.TEXTURE_2D_ARRAY, { wrap: gl.REPEAT, min: filter, anisotropy: detail < 1 ? 1 : 8 });
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(size) + 1, format, size, size, names.length);
    await Promise.all(
      names.map(async (name, layer) => {
        const image = await picture(`${name}.${kind}.avif`, true, size / 1024);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, made.id);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, image);
        image.close();
        step(null);
      }),
    );
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, made.id);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    return made;
  };

  const light = (file: string) => flat(file, false, gl.RGBA8, detail < 1 ? 0.5 : 1, { maxLod: 3 });
  const [parts, color, relief, lamps, glow, rest, mural] = await Promise.all([
    unpack(about).then(step),
    stack("color", gl.SRGB8_ALPHA8),
    stack("relief", gl.RGBA8),
    light("light-lamps.avif"),
    light("light-glow.avif"),
    light("light-rest.avif"),
    flat("mural.avif", true, gl.SRGB8_ALPHA8, detail < 1 ? 0.5 : 1, { anisotropy: detail < 1 ? 1 : 4 }),
  ]);

  const id = gl.createVertexArray()!;
  gl.bindVertexArray(id);
  const attribute = (at: number, data: ArrayBufferView<ArrayBuffer>, size: number, type: number, normalized: boolean) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, type, normalized, 0, 0);
  };
  attribute(0, parts.position, 4, gl.UNSIGNED_SHORT, false);
  attribute(1, parts.normal, 4, gl.BYTE, true);
  attribute(2, parts.tint, 4, gl.UNSIGNED_BYTE, false);
  attribute(3, parts.uv, 2, gl.UNSIGNED_SHORT, true);
  attribute(4, parts.light, 2, gl.UNSIGNED_SHORT, true);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, parts.index, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return { about, world: id, surfaces: { color, relief, layers: new Map(names.map((name, k) => [name, k])) }, light: { lamps, glow, rest, scales }, mural };
}
