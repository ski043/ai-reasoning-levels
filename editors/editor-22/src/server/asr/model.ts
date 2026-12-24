// The speech recognition model fetched by scripts/fetch-models.mjs.
export const ASR_MODEL = 'onnx-community/whisper-base_timestamped';
export const ASR_DTYPE = { encoder_model: 'fp32', decoder_model_merged: 'q4' } as const;
export const ASR_FILES = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model.onnx',
  'onnx/decoder_model_merged_q4.onnx',
];
