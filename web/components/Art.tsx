// Hand-drawn SVG art for THAW. No external assets.

export function Yeti({ size = 72, swing = false }: { size?: number; swing?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" className={swing ? 'yeti swing' : 'yeti'}>
      <defs>
        <radialGradient id="fur" cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#cfe3f2" />
        </radialGradient>
      </defs>
      {/* pickaxe */}
      <g className="pick">
        <rect x="86" y="18" width="6" height="58" rx="3" fill="#8a5a3b" transform="rotate(28 89 47)" />
        <path d="M70 18 C 84 6, 104 8, 116 20 L 112 24 C 100 16, 86 16, 74 24 Z" fill="#9fb3c8" stroke="#5f7489" strokeWidth="2" />
      </g>
      {/* body */}
      <path d="M22 104 C 16 70, 26 40, 60 34 C 94 40, 104 70, 98 104 Z" fill="url(#fur)" stroke="#a9c3d8" strokeWidth="2" />
      {/* tufts */}
      <path d="M40 36 l6 -10 l4 9 l6 -11 l4 11 l6 -10 l4 11" fill="none" stroke="#cfe3f2" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      {/* face */}
      <ellipse cx="60" cy="62" rx="22" ry="18" fill="#7fa7c4" />
      <circle cx="52" cy="58" r="4" fill="#0b1726" />
      <circle cx="68" cy="58" r="4" fill="#0b1726" />
      <circle cx="53.5" cy="56.5" r="1.3" fill="#fff" />
      <circle cx="69.5" cy="56.5" r="1.3" fill="#fff" />
      <path d="M52 69 Q 60 75 68 69" fill="none" stroke="#0b1726" strokeWidth="3" strokeLinecap="round" />
      {/* arms and feet */}
      <path d="M26 72 Q 14 82 22 92" fill="none" stroke="#cfe3f2" strokeWidth="10" strokeLinecap="round" />
      <path d="M94 70 Q 104 60 98 50" fill="none" stroke="#cfe3f2" strokeWidth="10" strokeLinecap="round" />
      <ellipse cx="42" cy="106" rx="12" ry="5" fill="#a9c3d8" />
      <ellipse cx="78" cy="106" rx="12" ry="5" fill="#a9c3d8" />
    </svg>
  );
}

export function Coin({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="9" fill="#ffd36b" stroke="#c9952b" strokeWidth="1.5" />
      <path d="M7 6 v8 h6" fill="none" stroke="#9a6a12" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Bolt({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <path d="M11 1 L3 12 h6 l-2 7 l9 -12 h-6 z" fill="#ff8a3d" stroke="#b44f12" strokeWidth="1" strokeLinejoin="round" />
    </svg>
  );
}

export function Snowflake({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <g stroke="#9fdcff" strokeWidth="1.8" strokeLinecap="round">
        <path d="M10 1 v18 M2.2 5.5 l15.6 9 M2.2 14.5 l15.6 -9" />
        <path d="M8 3 l2 2 l2 -2 M8 17 l2 -2 l2 2" fill="none" />
      </g>
    </svg>
  );
}
