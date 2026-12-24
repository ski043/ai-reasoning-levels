import { Progress as P } from 'radix-ui';
import type { CSSProperties } from 'react';
import { cx } from './lib/cx';
import css from './Progress.module.css';

export interface ProgressProps {
  /** 0..1; null while the length is not known. */
  value: number | null;
  /** What is in progress, for screen readers. */
  label: string;
  className?: string;
}

const percent = (v: number | null) => (v === null ? null : Math.round(Math.min(1, Math.max(0, v)) * 100));

export function ProgressBar({ value, label, className }: ProgressProps) {
  return (
    <P.Root className={cx(css.bar, className)} value={percent(value)} aria-label={label}>
      <P.Indicator className={css.fill} style={value === null ? undefined : { transform: `scaleX(${(percent(value) ?? 0) / 100})` }} />
    </P.Root>
  );
}

const R = 8;
const ROUND = 2 * Math.PI * R;

/** Small round progress for tiles and buttons. */
export function ProgressRing({ value, label, size = 20, className }: ProgressProps & { size?: number }) {
  return (
    <P.Root className={cx(css.ring, value === null && css.spin, className)} value={percent(value)} aria-label={label} style={{ width: size, height: size }}>
      <Ring share={value === null ? 0.25 : (percent(value) ?? 0) / 100} size={size} />
    </P.Root>
  );
}

function Ring({ share, size }: { share: number; size: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden>
      <circle className={css.rail} cx="10" cy="10" r={R} />
      <circle className={css.arc} cx="10" cy="10" r={R} style={{ strokeDasharray: `${share * ROUND} ${ROUND}` }} />
    </svg>
  );
}

/** Something is happening and takes a moment. Decorative: say what is happening in text or in the parent's label. */
export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <span className={cx(css.ring, css.spin, className)} style={{ width: size, height: size }} aria-hidden>
      <Ring share={0.25} size={size} />
    </span>
  );
}

export interface SkeletonProps { width?: CSSProperties['width']; height?: CSSProperties['height']; className?: string }

/** Keeps the place of something that is still loading. */
export function Skeleton({ width = '100%', height = 12, className }: SkeletonProps) {
  return <span className={cx(css.skeleton, className)} style={{ width, height }} aria-hidden />;
}
