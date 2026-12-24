// A small picture of a text style, drawn by the same engine that draws it in the video.

import { useEffect, useRef, useState } from 'react';
import { type TextSpec, titleSpec } from '../../../shared/evaluate.ts';
import type { Title } from '../../../shared/model.ts';
import type { TitlePreset } from '../../../shared/presets.ts';
import { textEngine, onFontsLoaded } from '../engine/text.ts';

export function useFonts(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const off = onFontsLoaded(() => setN((x) => x + 1));
    return () => void off();
  }, []);
  return n;
}

export function TextPreview({ preset, spec, width = 144, height = 72 }: { preset?: TitlePreset; spec?: TextSpec; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fonts = useFonts();
  useEffect(() => {
    const canvas = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d')!;
    const text = spec ?? { ...titleSpec(preset as Title, 100), px: 100 };
    void textEngine.prepare([text]);
    const size = textEngine.measure(text, 4000);
    if (!size) return;
    const scale = Math.min((width * ratio * 0.9) / size.width, (height * ratio * 0.82) / size.height, (height * ratio * 0.5) / text.px);
    const bitmap = textEngine.rasterize(text, 4000, scale, {});
    if (!bitmap) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const image = new ImageData(new Uint8ClampedArray(bitmap.data), bitmap.width, bitmap.height);
    void createImageBitmap(image).then((b) => ctx.drawImage(b, canvas.width / 2 - bitmap.ax, canvas.height / 2 - bitmap.ay));
  }, [preset, spec, width, height, fonts]);
  return <canvas ref={ref} style={{ width, height }} />;
}
