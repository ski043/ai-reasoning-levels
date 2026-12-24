import fs from 'node:fs'
import path from 'node:path'
import { Kernel, KERNEL_IMPORTS } from '../shared/kernel.ts'
import { ROOT } from './config.ts'

export function loadKernel(): Kernel {
  const mod = new WebAssembly.Module(fs.readFileSync(path.join(ROOT, 'build/pixels.wasm')))
  return new Kernel(new WebAssembly.Instance(mod, KERNEL_IMPORTS).exports)
}
