import { useEffect, useRef } from 'react';
import { timeToFrame } from '@shared/timing';
import type { Project } from '@shared/types';
import { drawStill } from '../engine';

export interface StillProps {
  project: Project;
  /** Seconds. */
  time: number;
  /** Size on the screen; it has to have the shape of the project. */
  width: number;
  height: number;
  /** What it shows, for screen readers. Without it the picture is decoration. */
  label?: string;
  className?: string;
}

/** A finished frame of any state of a project, drawn exactly as the viewer and the export draw it. */
export function Still({ project, time, width, height, label, className }: StillProps) {
  const canvas = useRef<HTMLCanvasElement>(null), scale = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(2, Math.round(width * scale)), h = Math.max(2, Math.round(height * scale));
  // A picture that cannot be drawn stays black; the viewer already says why.
  useEffect(() => { if (canvas.current) drawStill(canvas.current, project, timeToFrame(time, project.fps)).catch(() => {}); }, [project, time, w, h]);
  return <canvas ref={canvas} width={w} height={h} style={{ width, height }} className={className} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />;
}
