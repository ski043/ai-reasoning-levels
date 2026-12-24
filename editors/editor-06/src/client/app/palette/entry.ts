import type { LucideIcon } from 'lucide-react';

/** One line of the command search. */
export interface Entry {
  id: string;
  label: string;
  group: string;
  /** Other words this can be found by. */
  also?: string;
  /** Quiet text at the end of the line. */
  detail?: string;
  /** What to do first, shown at the end of the line while it is disabled. */
  needs?: string;
  keys?: string[];
  icon?: LucideIcon;
  /** A switch that is on, or a value that is set now. */
  checked?: boolean;
  disabled?: boolean;
  /** Only leads to a place. Such entries come before those that change the video when both fit about equally well. */
  opens?: boolean;
  run(): void;
}
