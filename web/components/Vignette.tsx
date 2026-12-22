import { shapeOf } from '@/lib/ice.ts';
import type { Block } from '@/lib/thaw.ts';
import { CoinArt, Mark } from './Art';
import { Tile } from './Board';

const W = 16;
const H = 10;
const block = (x: number, y: number, over: Partial<Block> = {}): Block => ({
  id: `${x}-${y}`, x, y, hp: 3, maxHp: 3, pot: 0n, broken: false, strikes: 0, refreezes: 0, fee: 0n, version: '0', ...over,
});

/** Illustration of one outcome, drawn with the same blocks the game uses. */
export function Vignette({ kind }: { kind: 'jackpot' | 'fault' | 'refreeze' }) {
  const wide = kind === 'jackpot';
  const x0 = wide ? 3 : 4;
  const cols = wide ? 5 : 3;
  const mid = [5, 4] as const;
  const [cx, cy] = shapeOf(mid[0], mid[1], W, H).c;
  const cells: Block[] = [];
  for (let y = 3; y < 6; y++)
    for (let x = x0; x < x0 + cols; x++) {
      const center = x === mid[0] && y === mid[1];
      const beside = Math.abs(x - mid[0]) + Math.abs(y - mid[1]) === 1;
      cells.push(block(x, y, { broken: center && kind !== 'refreeze', hp: kind === 'fault' && beside ? 1 : 3 }));
    }
  const coins = [[-66, -34, 1.7], [-30, -62, 2.2], [14, -40, 2.7], [58, -66, 1.9], [84, -26, 1.5], [-6, -2, 2.3], [38, 4, 1.8], [-48, 6, 1.6]];
  return (
    <svg className="vignette" viewBox={`${x0 * 100 + 6} 246 ${cols * 100 - 12} 228`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect x={x0 * 100 - 40} y="200" width={cols * 100 + 80} height="320" fill="#17395c" />
      {cells.map((b) => (
        <Tile key={b.id} b={b} w={W} h={H} sel={false} busy={false} maxPot={1n} fxAt={0} interactive={false} />
      ))}
      {kind === 'jackpot' &&
        coins.map(([dx, dy, k], i) => (
          <g key={i} transform={`translate(${cx + dx - 12 * k} ${cy + dy + 12 - 12 * k}) scale(${k})`}>
            <CoinArt />
          </g>
        ))}
      {kind === 'fault' && (
        <g transform={`translate(${cx} ${cy}) scale(1.35)`}>
          <circle r="27" fill="#ff8552" stroke="#10243a" strokeWidth="5" />
          <path d="M5 -18L-12 4H-1L-5 18L12 -5H1Z" fill="#fff3c4" stroke="#10243a" strokeWidth="3.5" strokeLinejoin="round" />
        </g>
      )}
      {kind === 'refreeze' && (
        <g transform={`translate(${cx - 72} ${cy - 74})`}>
          <Mark size={144} />
        </g>
      )}
    </svg>
  );
}
