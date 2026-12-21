'use client';

import { memo } from 'react';
import type { Block, Charge, GlacierState, Outcome } from '@/lib/thaw.ts';
import { fmtTlofi } from '@/lib/thaw.ts';
import { Glyph } from './Art';

export type Fx = { kind: 'hit' | Outcome; at: number };

type Props = {
  state: GlacierState;
  fx: Record<string, Fx>;
  charges: Charge[];
  pending: Set<string>;
  selected: string | null;
  onSelect: (b: Block) => void;
  onBlast: (c: Charge) => void;
};

function BoardImpl({ state, fx, charges, pending, selected, onSelect, onBlast }: Props) {
  const chargeAt = new Map(charges.map((c) => [`${c.x},${c.y}`, c]));
  const now = Date.now();
  const maxPot = state.blocks.reduce((m, b) => (!b.broken && b.pot > m ? b.pot : m), 1n);
  return (
    <div className="grid" style={{ gridTemplateColumns: `repeat(${state.width}, minmax(0, 1fr))` }} role="grid" aria-label="Glacier">
      {state.blocks.map((b) => {
        const f = fx[b.id];
        const fresh = f && now - f.at < 1800 ? `fx-${f.kind}` : '';
        const charge = chargeAt.get(`${b.x},${b.y}`);
        if (b.broken) {
          return (
            <div key={b.id} className={`tile gone ${fresh}`} aria-label={`Block ${b.x},${b.y}, broken`}>
              {charge ? (
                <button className="bolt" onClick={() => onBlast(charge)} aria-label={`Blast around ${b.x},${b.y}`}>
                  ⚡
                </button>
              ) : null}
            </div>
          );
        }
        const cls = ['tile', selected === b.id && 'sel', pending.has(b.id) && 'pending', b.hp === 1 && 'last', fresh]
          .filter(Boolean)
          .join(' ');
        return (
          <button
            key={b.id}
            className={cls}
            style={{ ['--pot' as string]: (Number((b.pot * 100n) / maxPot) / 100).toFixed(2) }}
            onClick={() => onSelect(b)}
            aria-label={`Block ${b.x},${b.y}, ${b.hp} of ${b.maxHp} HP, ${fmtTlofi(b.pot)} tLOFI inside`}
          >
            <span className="hp">
              {Array.from({ length: b.maxHp }).map((_, i) => (
                <i key={i} className={i < b.hp ? 'on' : ''} />
              ))}
            </span>
            {b.refreezes > 0 && <span className="rf">✻</span>}
            {b.pot > 0n && (
              <span className="val">
                <Glyph />
                {fmtTlofi(b.pot)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const Board = memo(BoardImpl);
