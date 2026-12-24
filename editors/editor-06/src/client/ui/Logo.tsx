/** The mark of the editor: two takes, cut and swapped at the playhead. */
export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" role="img" aria-label="Rushes">
      <path d="M0 5h8v4H0zM12 11h8v4h-8z" fill="var(--ink)" />
      <path d="M12 5h5v4h-5zM3 11h5v4H3z" fill="var(--ink-off)" />
      <path d="M9 2h2v16H9z" fill="var(--signal)" />
    </svg>
  );
}
