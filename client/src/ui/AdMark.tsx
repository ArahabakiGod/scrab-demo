export function AdMark({ size = 16 }: { size?: number }) {
  return (
    <svg className="ad-mark" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M6.3 4.9 11.3 8 6.3 11.1z" fill="currentColor" />
    </svg>
  );
}
