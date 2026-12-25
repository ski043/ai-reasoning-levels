export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="6.5" fill="var(--accent)" />
      <circle cx="11" cy="11" r="6.6" fill="var(--accent-text)" />
      <circle cx="11" cy="7.5" r="1.65" fill="var(--accent)" />
      <circle cx="7.95" cy="12.75" r="1.65" fill="var(--accent)" />
      <circle cx="14.05" cy="12.75" r="1.65" fill="var(--accent)" />
      <circle cx="11" cy="11" r="0.8" fill="var(--accent)" />
      <path d="M11 17.6h9" stroke="var(--accent-text)" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}
