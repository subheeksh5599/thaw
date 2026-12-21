// Small hand-drawn marks. No external assets.

/** tLOFI mark: three stacked ice shards. */
export function Glyph({ size = 11 }: { size?: number }) {
  return (
    <svg className="glyph" width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      <path d="M1 3.2h10l-1.4 1.6H2.4z" fill="#9fe3ff" />
      <path d="M2 6.2h8l-1.4 1.6H3.4z" fill="#6cc4f0" />
      <path d="M3 9.2h6l-1.4 1.6H4.4z" fill="#3d97d6" />
    </svg>
  );
}

/** Yeti face mark for the wordmark. */
export function YetiMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 29 C3 16, 8 6, 16 5 C24 6, 29 16, 27 29 Z" fill="#f0eee9" />
      <path d="M11 6 l2-3 l1.5 3 l1.5-3.5 l1.5 3.5 l1.5-3 l1.5 3" fill="none" stroke="#f0eee9" strokeWidth="1.6" strokeLinejoin="round" />
      <ellipse cx="16" cy="16" rx="7" ry="5.6" fill="#0a0d16" />
      <circle cx="13.4" cy="15" r="1.3" fill="#9fe3ff" />
      <circle cx="18.6" cy="15" r="1.3" fill="#9fe3ff" />
      <path d="M13.5 18.6 Q16 20.2 18.5 18.6" fill="none" stroke="#9fe3ff" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** Deterministic little avatar from an address. */
export function Avatar({ seed, size = 22 }: { seed: string; size?: number }) {
  let h = 0;
  for (let i = 2; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const a = h % 360;
  const b = (a + 40 + (h >> 9) % 80) % 360;
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${a} 55% 62%), hsl(${b} 60% 38%))` }}
      aria-hidden="true"
    />
  );
}
