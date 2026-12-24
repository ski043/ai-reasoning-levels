import fs from 'node:fs';
import path from 'node:path';
import { MODEL_DIR } from './config.ts';

export const CAPTION_MODEL = 'onnx-community/whisper-base_timestamped';
export const CAPTION_DTYPE = { encoder_model: 'fp32', decoder_model_merged: 'q4' } as const;

export function captionsAvailable(): boolean {
  const dir = path.join(MODEL_DIR, CAPTION_MODEL, 'onnx');
  return fs.existsSync(path.join(dir, 'encoder_model.onnx')) && fs.existsSync(path.join(dir, 'decoder_model_merged_q4.onnx'));
}
