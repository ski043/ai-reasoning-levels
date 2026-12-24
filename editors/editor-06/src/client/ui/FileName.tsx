import css from './FileName.module.css';

/** So much of the end always stays: "_0012.MP4". */
const END = 10;

/** A file name that is shortened in the middle, because its end holds what tells two recordings apart: the number. */
export function FileName({ name, className }: { name: string; className?: string }) {
  // Whole characters: a name may end in an emoji.
  const chars = [...name];
  let cut = chars.length > END + 4 ? chars.length - END : 0;
  // The dots stand close to the end of the name, not before a space.
  while (cut && chars[cut] === ' ') cut++;
  if (!cut) return <span className={className}>{name}</span>;
  return <span className={`${css.name} ${className ?? ''}`}><span className={css.start}>{chars.slice(0, cut).join('')}</span><span className={css.end}>{chars.slice(cut).join('')}</span></span>;
}
