import { HEADER_VEC4, layoutOf, packUniforms, toWgsl, type ShaderDef } from './shader.ts';
import { writeHeader, type DrawCall, type Gpu, type Tex, type TexFormat } from './types.ts';

/** WebGPU backend, used by the server through Dawn. */

const FORMATS: Record<TexFormat, GPUTextureFormat> = { rgba8: 'rgba8unorm', rgba16f: 'rgba16float', r8: 'r8unorm' };
const BYTES: Record<TexFormat, number> = { rgba8: 4, rgba16f: 8, r8: 1 };
const UNIFORM_BYTES = 1 << 18;
const ALIGN = 256;

class GpuTexture implements Tex {
  readonly width: number;
  readonly height: number;
  readonly format: TexFormat;
  readonly handle: GPUTexture;
  readonly view: GPUTextureView;

  constructor(handle: GPUTexture, width: number, height: number, format: TexFormat) {
    this.handle = handle;
    this.view = handle.createView();
    this.width = width;
    this.height = height;
    this.format = format;
  }
}

export interface Readback {
  bytes: Uint8Array;
  bytesPerRow: number;
  release(): void;
}

export class WebGpuGpu implements Gpu {
  readonly kind = 'webgpu';
  readonly maxTextureSize: number;
  readonly device: GPUDevice;
  private modules = new Map<ShaderDef, GPUShaderModule>();
  private pipelines = new Map<ShaderDef, Map<string, GPURenderPipeline>>();
  private sampler: GPUSampler;
  private uniforms: GPUBuffer;
  private staging = new Float32Array(UNIFORM_BYTES / 4);
  private cursor = 0;
  private encoder: GPUCommandEncoder | null = null;
  private readPool = new Map<number, GPUBuffer[]>();

  constructor(device: GPUDevice) {
    this.device = device;
    this.maxTextureSize = device.limits.maxTextureDimension2D;
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.uniforms = device.createBuffer({ size: UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  createTexture(width: number, height: number, format: TexFormat = 'rgba8'): GpuTexture {
    const handle = this.device.createTexture({
      size: [width, height],
      format: FORMATS[format],
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    return new GpuTexture(handle, width, height, format);
  }

  destroyTexture(tex: Tex): void {
    this.flush();
    (tex as GpuTexture).handle.destroy();
  }

  upload(tex: Tex, pixels: Uint8Array): void {
    // Draws recorded so far must still see the old content.
    this.flush();
    this.device.queue.writeTexture(
      { texture: (tex as GpuTexture).handle },
      pixels as Uint8Array<ArrayBuffer>,
      { bytesPerRow: tex.width * BYTES[tex.format], rowsPerImage: tex.height },
      [tex.width, tex.height],
    );
  }

  private pipeline(def: ShaderDef, format: GPUTextureFormat, over: boolean): GPURenderPipeline {
    let variants = this.pipelines.get(def);
    if (!variants) this.pipelines.set(def, (variants = new Map()));
    const key = `${format}:${over}`;
    const known = variants.get(key);
    if (known) return known;
    let module = this.modules.get(def);
    if (!module) {
      module = this.device.createShaderModule({ label: def.name, code: toWgsl(def) });
      this.modules.set(def, module);
    }
    const blend: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    const bindings: GPUBindGroupLayoutEntry[] = [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ...def.textures.map((_name, i): GPUBindGroupLayoutEntry => ({ binding: i + 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } })),
    ];
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [this.device.createBindGroupLayout({ entries: bindings })] });
    const pipeline = this.device.createRenderPipeline({
      label: def.name,
      layout,
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend: over ? { color: blend, alpha: blend } : undefined }] },
      primitive: { topology: 'triangle-strip' },
    });
    variants.set(key, pipeline);
    return pipeline;
  }

  draw(call: DrawCall): void {
    const target = call.target as GpuTexture | null;
    if (!target) throw new Error('The server has no screen to draw to');
    const { size } = layoutOf(call.shader);
    const bytes = (HEADER_VEC4 + size) * 16;
    if (this.cursor + bytes > UNIFORM_BYTES) this.flush();
    const at = this.cursor / 4;
    writeHeader(this.staging, at, call, target.width, target.height);
    packUniforms(call.shader, call.uniforms, this.staging, at + HEADER_VEC4 * 4);
    const pipeline = this.pipeline(call.shader, FORMATS[target.format], call.blend === 'over');
    const group = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniforms, offset: this.cursor, size: bytes } },
        { binding: 1, resource: this.sampler },
        ...call.shader.textures.map((_name, i): GPUBindGroupEntry => ({ binding: i + 2, resource: (call.textures![i] as GpuTexture).view })),
      ],
    });
    this.cursor += Math.ceil(bytes / ALIGN) * ALIGN;
    this.encoder ??= this.device.createCommandEncoder();
    const pass = this.encoder.beginRenderPass({
      colorAttachments: [{
        view: target.view,
        loadOp: call.clear ? 'clear' : 'load',
        clearValue: call.clear ? [...call.clear] : undefined,
        storeOp: 'store',
      }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(4);
    pass.end();
  }

  /** Sends everything recorded so far to the GPU. */
  flush(): void {
    if (!this.encoder) return;
    this.device.queue.writeBuffer(this.uniforms, 0, this.staging, 0, this.cursor / 4);
    this.device.queue.submit([this.encoder.finish()]);
    this.encoder = null;
    this.cursor = 0;
  }

  /** Starts reading a texture; several reads may be in flight at once. */
  read(tex: Tex): Promise<Readback> {
    const bytesPerRow = Math.ceil((tex.width * BYTES[tex.format]) / 256) * 256;
    const size = bytesPerRow * tex.height;
    const buffer = this.readPool.get(size)?.pop()
      ?? this.device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this.encoder ??= this.device.createCommandEncoder();
    this.encoder.copyTextureToBuffer({ texture: (tex as GpuTexture).handle }, { buffer, bytesPerRow }, [tex.width, tex.height]);
    this.flush();
    return buffer.mapAsync(GPUMapMode.READ).then(() => ({
      bytes: new Uint8Array(buffer.getMappedRange()),
      bytesPerRow,
      release: () => {
        buffer.unmap();
        const pool = this.readPool.get(size);
        if (pool) pool.push(buffer);
        else this.readPool.set(size, [buffer]);
      },
    }));
  }
}
