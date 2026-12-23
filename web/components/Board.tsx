'use client';

import { memo, useMemo } from 'react';
import { blend, CELL_H, CELL_W, iceColors, ridge, shapeOf, silhouette } from '@/lib/ice.ts';
import type { Block, Charge, GlacierState, Outcome } from '@/lib/thaw.ts';
import { fmtTlofi } from '@/lib/thaw.ts';
import { CoinArt, Miner, MINER_RATIO, Pick, tokenColor } from './Art';

export type Fx = { kind: 'hit' | 'regrown' | Outcome; at: number; label?: string };
export type Rival = { addr: string; name: string; x: number; y: number };

type Props = {
  state: GlacierState;
  fx?: Record<string, Fx>;
  charges?: Charge[];
  rivals?: Rival[];
  pending?: Set<string>;
  selected?: string | null;
  onPick?: (b: Block) => void;
  onBlast?: (c: Charge) => void;
  onMove?: (dx: number, dy: number) => void;
  /** Space above the ice, in drawing units. */
  sky?: number;
  /** Yeti height in drawing units, and the column he stands on when nothing is selected. */
  yeti?: number;
  yetiCol?: number;
  /** Run the sea off both edges, for a full-width page. */
  bleed?: boolean;
};

const INK = '#10243a';
const NONE: never[] = [];
const NO_FX: Record<string, Fx> = {};
const EMPTY = new Set<string>();

type TileProps = { b: Block; w: number; h: number; sel: boolean; busy: boolean; maxPot: bigint; small?: bigint; fxAt: number; fxKind?: string; interactive: boolean; onPick?: (b: Block) => void };

export const Tile = memo(
  function Tile({ b, w, h, sel, busy, maxPot, small = 0n, fxAt, fxKind, interactive, onPick }: TileProps) {
    const g = useMemo(() => shapeOf(b.x, b.y, w, h), [b.x, b.y, w, h]);
    const c = iceColors(b.y, h);
    const press = interactive
      ? { role: 'button', tabIndex: sel ? 0 : -1, 'aria-pressed': sel, onClick: () => onPick?.(b) }
      : {};
    if (b.broken) {
      return (
        <g className={`t hole ${sel ? 'sel' : ''}`} {...press} aria-label={interactive ? `Hole at ${b.x},${b.y}` : undefined}>
          <path d={g.outline} className="hit" fill="#17395c" />
          <path
            d={`M${g.c[0] - 26} ${g.c[1] + 30}l9 -13 11 4 8 -9 12 8 9 10z`}
            fill={blend(c.base, '#17395c', 0.45)}
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </g>
      );
    }
    const share = Number((b.pot * 1000n) / (maxPot || 1n)) / 1000;
    const r = b.pot > 0n ? 0.78 + Math.sqrt(share) * 0.62 : 0;
    const hurt = b.maxHp - b.hp;
    return (
      <g
        key={fxAt}
        className={`t ${busy ? 'busy' : ''} ${b.hp === 1 ? 'last' : ''} ${fxKind ? `fx-${fxKind}` : ''}`}
        {...press}
        aria-label={interactive ? `Block ${b.x},${b.y}: ${b.hp} of ${b.maxHp} HP, ${fmtTlofi(b.pot)} tLOFI inside` : undefined}
      >
        <path d={g.outline} fill={c.base} className="hit" />
        <path d={g.top} fill={c.light} />
        <path d={g.left} fill={c.soft} />
        <path d={g.right} fill={c.dark} />
        <path d={g.bottom} fill={c.deep} />
        <path d={g.glint} fill="#fff" opacity="0.5" />
        {g.cracks.slice(0, Math.min(hurt, 4)).map((d) => (
          <g key={d}>
            <path d={d} fill="none" stroke="#fff" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" opacity="0.75" />
            <path d={d} fill="none" stroke={INK} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
          </g>
        ))}
        <path d={g.outline} fill="none" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        {g.snow && <path d={g.snow} fill="#fff" stroke={INK} strokeWidth="4" strokeLinejoin="round" />}
        {b.pot > 0n && (
          <g className="loot">
            {/* the bottom row sits in the water, so its numbers move up */}
            <g transform={b.y === h - 1 ? 'translate(0 -11)' : undefined}>
            <g transform={`translate(${g.c[0] - 12 * r} ${g.c[1] - (b.pot > small ? 9 : 0) - 12 * r}) scale(${r})`}>
              <CoinArt />
            </g>
            {/* a lone strike fee is just a small coin; a number means there is something worth mining */}
            {b.pot > small && (
              <text x={g.c[0]} y={g.c[1] + 27} className="pot">
                {fmtTlofi(b.pot)}
              </text>
            )}
            </g>
          </g>
        )}
      </g>
    );
  },
  (p, q) =>
    p.b.id === q.b.id &&
    p.b.hp === q.b.hp &&
    p.b.pot === q.b.pot &&
    p.b.broken === q.b.broken &&
    p.sel === q.sel &&
    p.busy === q.busy &&
    p.maxPot === q.maxPot &&
    p.fxAt === q.fxAt &&
    p.onPick === q.onPick,
);

function Burst({ x, y, f }: { x: number; y: number; f: Fx }) {
  const tone = f.kind === 'jackpot' ? '#ffc93c' : f.kind === 'fault' ? '#ff8552' : '#ffffff';
  const count = f.kind === 'hit' ? 6 : 12;
  return (
    <g className={`burst ${f.kind}`} transform={`translate(${x} ${y})`} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => {
        const a = (i / count) * Math.PI * 2 + 0.4;
        const far = f.kind === 'hit' ? 52 : 74 + (i % 3) * 24;
        return (
          <path
            key={i}
            d="M-8 5L0 -10L9 4Z"
            fill={i % 2 ? '#dff4ff' : tone}
            stroke={INK}
            strokeWidth="2.5"
            style={{ ['--dx' as string]: `${Math.cos(a) * far}px`, ['--dy' as string]: `${Math.sin(a) * far * 0.8}px`, ['--r' as string]: `${i * 67}deg` }}
          />
        );
      })}
      {f.label && (
        <text className="shout" y="-22">
          {f.label}
        </text>
      )}
    </g>
  );
}

function waves(width: number) {
  const n = Math.round(width / 80);
  const q = width / n / 4;
  return `q${q} -17 ${2 * q} 0t${2 * q} 0`.repeat(n);
}

function BoardImpl({ state, fx = NO_FX, charges = NONE, rivals = NONE, pending = EMPTY, selected = null, onPick, onBlast, onMove, sky = 262, yeti = 214, yetiCol = 11, bleed = false }: Props) {
  const { width: w, height: h, blocks } = state;
  const W = w * CELL_W;
  const H = h * CELL_H;
  const SEA = 46;
  const maxPot = blocks.reduce((m, b) => (!b.broken && b.pot > m ? b.pot : m), 1n);
  const mass = useMemo(() => silhouette(w, h), [w, h]);
  const sel = blocks.find((b) => b.id === selected);
  const center = (x: number, y: number) => shapeOf(x, y, w, h).c;

  // The yeti walks the ridge to the selected column, or to the nearest column that still has a top block.
  const want = sel?.x ?? yetiCol;
  const tops = blocks.filter((b) => b.y === 0 && !b.broken).map((b) => b.x);
  const col = tops.length ? tops.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)) : want;
  const yw = yeti * MINER_RATIO;
  const yx = Math.min(W - yw - 4, Math.max(4, (col + 0.5) * CELL_W - yw * 0.4));
  const yy = (ridge(col, w) + ridge(col + 1, w)) / 2 - yeti + 4;
  const interactive = Boolean(onPick);
  const selShape = sel ? shapeOf(sel.x, sel.y, w, h) : null;

  return (
    <svg
      className={`board ${interactive ? 'live' : ''}`}
      viewBox={`0 ${-sky} ${W} ${H + sky + SEA}`}
      role={interactive ? 'group' : 'img'}
      aria-label={`The glacier: ${blocks.filter((b) => !b.broken).length} of ${blocks.length} blocks standing`}
      onKeyDown={(e) => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!d || !onMove) return;
        e.preventDefault();
        onMove(d[0], d[1]);
      }}
    >
      <path d={mass} fill="#17395c" stroke={INK} strokeWidth="9" strokeLinejoin="round" />
      {blocks.map((b) => {
        const f = fx[b.id];
        return (
          <Tile
            key={b.id}
            b={b}
            w={w}
            h={h}
            sel={b.id === selected}
            busy={pending.has(b.id)}
            maxPot={maxPot}
            small={state.fee * 5n}
            fxAt={f?.at ?? 0}
            fxKind={f?.kind}
            interactive={interactive}
            onPick={onPick}
          />
        );
      })}
      <g className="walker" style={{ transform: `translate(${yx}px, ${yy}px)` }}>
        <Miner id="walker" width={yw} height={yeti} className={pending.size ? 'swing' : 'idle'} />
      </g>
      {selShape && (
        <g className="cursor" pointerEvents="none">
          <path d={selShape.outline} fill="none" stroke={INK} strokeWidth="13" strokeLinejoin="round" />
          <path d={selShape.outline} fill="none" stroke="#ffc93c" strokeWidth="7" strokeLinejoin="round" />
        </g>
      )}
      {[...pending].map((id) => {
        const b = blocks.find((k) => k.id === id);
        if (!b || b.broken) return null;
        const [cx, cy] = center(b.x, b.y);
        return (
          <g key={id} transform={`translate(${cx + 18} ${cy - 84})`} pointerEvents="none">
            <Pick className="chop" width={92} height={111} />
          </g>
        );
      })}
      {charges.map((c) => {
        const [cx, cy] = center(c.x, c.y);
        return (
          <g
            key={c.id}
            className="charge"
            transform={`translate(${cx} ${cy})`}
            role="button"
            tabIndex={0}
            aria-label={`Use the charge at ${c.x},${c.y}`}
            onClick={() => onBlast?.(c)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              e.stopPropagation();
              onBlast?.(c);
            }}
          >
            <circle r="27" fill="#ff8552" stroke={INK} strokeWidth="5" />
            <path d="M5 -18L-12 4H-1L-5 18L12 -5H1Z" fill="#fff3c4" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
          </g>
        );
      })}
      {rivals.map((r) => {
        const [cx, cy] = center(r.x, r.y);
        return (
          <g key={r.addr} className="rival" style={{ transform: `translate(${cx + 30}px, ${cy - 26}px)` }} pointerEvents="none">
            <circle r="17" fill={tokenColor(r.addr, r.name)} stroke={INK} strokeWidth="4" />
            <text y="7">{r.name.replace(/^0x/, '').charAt(0).toUpperCase()}</text>
          </g>
        );
      })}
      {blocks.map((b) => {
        const f = fx[b.id];
        if (!f) return null;
        const [cx, cy] = center(b.x, b.y);
        return <Burst key={`${b.id}:${f.at}`} x={cx} y={cy} f={f} />;
      })}
      <path
        d={
          bleed
            ? `M-40 ${H - 5}${waves(W + 80)}V${H + SEA + 40}H-40Z`
            : `M-6 ${H - 5}${waves(W + 12)}q6 ${SEA - 6} -44 ${SEA - 6}H38q-50 0 -44 ${6 - SEA}Z`
        }
        fill="#2b86cf"
        stroke={INK}
        strokeWidth="5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const Board = memo(BoardImpl);
