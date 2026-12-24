/** The speech recognition model used for automatic captions. It runs on this computer. */
import fs from 'node:fs';
import path from 'node:path';
import { MODEL_DIR } from './config.ts';

export const SPEECH_MODEL = 'onnx-community/whisper-base_timestamped';
export const DTYPE = { encoder_model: 'fp32', decoder_model_merged: 'q4' } as const;

export const speechAvailable = () => fs.existsSync(path.join(MODEL_DIR, 'ready'));

export async function loadPipeline(allowDownload: boolean): Promise<any> {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.cacheDir = MODEL_DIR;
  env.allowRemoteModels = allowDownload;
  env.allowLocalModels = true;
  return pipeline('automatic-speech-recognition', SPEECH_MODEL, { dtype: DTYPE as any });
}
