'use client';

import { memo } from 'react';
import type { Block, Charge, GlacierState, Outcome } from '@/lib/thaw.ts';
import { fmtTlofi } from '@/lib/thaw.ts';

const CELL = 52;
const GAP = 4;

export type Fx = { kind: 'hit' | Outcome; at: number };

const CRACKS = [
  'M12 8 L22 20 L18 30 L28 42',
  'M40 6 L32 18 L38 26 L30 40',
  'M6 30 L18 28 L24 36 L20 46',
  'M44 30 L34 32 L30 22',
];

function depthFill(y: number, height: number) {
  const t = height <= 1 ? 0 : y / (height - 1);
  // top rows pale ice, deep rows dense blue
  const top = [214, 240, 255];
  const deep = [96, 150, 214];
  const c = top.map((v, i) => Math.round(v + (deep[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

type Props = {
  state: GlacierState;
  fx: Record<string, Fx>;
  charges: Charge[];
  pending: Set<string>;
  maxPot: bigint;
  onStrike: (b: Block) => void;
  onBlast: (c: Charge) => void;
  disabled: boolean;
};

function BoardImpl({ state, fx, charges, pending, maxPot, onStrike, onBlast, disabled }: Props) {
  const w = state.width * (CELL + GAP) - GAP;
  const h = state.height * (CELL + GAP) - GAP;
  const chargeAt = new Map(charges.map((c) => [`${c.x},${c.y}`, c]));
  const now = Date.now();
  return (
    <svg className="board" viewBox={`0 0 ${w} ${h}`} role="grid" aria-label="Glacier">
      <defs>
        <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="45%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="water" cx="50%" cy="50%" r="60%">
          <stop offset="0%" stopColor="#0d3b66" />
          <stop offset="100%" stopColor="#06182b" />
        </radialGradient>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {state.blocks.map((b) => {
        const x = b.x * (CELL + GAP);
        const y = b.y * (CELL + GAP);
        const f = fx[b.id];
        const fresh = f && now - f.at < 1600;
        const charge = chargeAt.get(`${b.x},${b.y}`);
        if (b.broken) {
          return (
            <g key={b.id} transform={`translate(${x},${y})`} className={`cell broken ${fresh ? `fx-${f.kind}` : ''}`}>
              <rect width={CELL} height={CELL} rx="10" fill="url(#water)" />
              <ellipse cx={CELL / 2} cy={CELL / 2} rx="14" ry="5" fill="none" stroke="#1f5f96" strokeWidth="1.5" className="ripple" />
              {charge && (
                <g
                  className="charge"
                  role="button"
                  tabIndex={0}
                  aria-label={`Blast around ${b.x},${b.y}`}
                  onClick={() => !disabled && onBlast(charge)}
                  onKeyDown={(e) => e.key === 'Enter' && !disabled && onBlast(charge)}
                >
                  <circle cx={CELL / 2} cy={CELL / 2} r="16" fill="#ff8a3d" filter="url(#glow)" />
                  <path d="M28 12 L19 28 h7 l-3 12 l11 -17 h-7 z" fill="#fff6e8" />
                </g>
              )}
            </g>
          );
        }
        const dmg = b.maxHp - b.hp;
        const potShare = maxPot > 0n ? Number((b.pot * 1000n) / maxPot) / 1000 : 0;
        const isPending = pending.has(b.id);
        return (
          <g
            key={b.id}
            transform={`translate(${x},${y})`}
            className={`cell ice ${fresh ? `fx-${f.kind}` : ''} ${isPending ? 'pending' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={`Block ${b.x},${b.y}, ${b.hp} of ${b.maxHp} HP, ${fmtTlofi(b.pot)} tLOFI inside`}
            onClick={() => !disabled && onStrike(b)}
            onKeyDown={(e) => e.key === 'Enter' && !disabled && onStrike(b)}
          >
            {b.pot > 0n && <rect width={CELL} height={CELL} rx="10" fill="#ffd36b" opacity={0.25 + potShare * 0.5} filter="url(#glow)" />}
            <rect width={CELL} height={CELL} rx="10" fill={depthFill(b.y, state.height)} stroke="#ffffff" strokeOpacity="0.6" />
            <rect width={CELL} height={CELL} rx="10" fill="url(#sheen)" />
            {CRACKS.slice(0, Math.min(CRACKS.length, Math.ceil((dmg / b.maxHp) * CRACKS.length))).map((d, i) => (
              <path key={i} d={d} fill="none" stroke="#24486e" strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />
            ))}
            {b.pot > 0n && (
              <g transform={`translate(${CELL / 2},${CELL - 10})`}>
                <circle cx="-14" cy="-1" r="5" fill="#ffd36b" stroke="#c9952b" />
                <text x="-6" y="3" className="pot">{fmtTlofi(b.pot)}</text>
              </g>
            )}
            <g transform="translate(6,8)">
              {Array.from({ length: b.maxHp }).map((_, i) => (
                <rect key={i} x={i * 7} y="0" width="5" height="4" rx="1" fill={i < b.hp ? '#0b3a63' : '#ffffff'} opacity={i < b.hp ? 0.75 : 0.5} />
              ))}
            </g>
            {b.refreezes > 0 && (
              <text x={CELL - 8} y="13" className="refrozen" textAnchor="end">
                ❄{b.refreezes}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export const Board = memo(BoardImpl);
