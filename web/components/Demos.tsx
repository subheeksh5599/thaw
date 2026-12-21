'use client';

import { useEffect, useState } from 'react';
import { Glyph } from './Art';

const OUTCOMES = [
  { key: 'jackpot', name: 'Jackpot', odds: 55, at: 30, line: 'The block shatters and the last hitter takes the whole pot.' },
  { key: 'fault', name: 'Fault line', odds: 25, at: 87, line: 'The pot pays out, plus a charge that blasts every neighbour.' },
  { key: 'refreeze', name: 'Refreeze', odds: 20, at: 64, line: 'The block heals with its pot intact. The striker freezes for 20s.' },
] as const;

const MAX = 3;
const BASE = 1200;
const FEE = 100;

/** A looping walk through one block's life: three strikes, the roll, the outcome. */
export function BreakDemo() {
  const [step, setStep] = useState(0);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStep(5);
      return;
    }
    const t = window.setInterval(() => {
      setStep((s) => {
        if (s >= 6) {
          setRound((r) => r + 1);
          return 0;
        }
        return s + 1;
      });
    }, 1100);
    return () => window.clearInterval(t);
  }, []);

  const o = OUTCOMES[round % OUTCOMES.length];
  const hits = Math.min(step, MAX);
  const hp = MAX - hits;
  const pot = BASE + hits * FEE;
  const rolled = step >= 4;
  const broken = step >= 5 && o.key !== 'refreeze';
  const status =
    step === 0
      ? 'A block with 3 HP and 1,200 tLOFI inside'
      : step < MAX
        ? `Strike ${step}: 100 tLOFI goes into this block`
        : step === MAX
          ? 'Last hit. The breaking transaction calls Sui randomness'
          : step === 4
            ? 'Rolling inside the same transaction'
            : `${o.name}: ${o.line}`;

  return (
    <div className={`demo ${o.key} s${step}`}>
      <div className="demo-stage">
        <div className={`demo-tile ${broken ? 'broken' : ''} ${step >= 1 && step <= MAX ? 'hit' : ''}`} key={`${round}-${step}`}>
          <div className="demo-hp">
            {Array.from({ length: MAX }).map((_, i) => (
              <i key={i} className={i < (step >= 5 && o.key === 'refreeze' ? MAX : hp) ? 'on' : ''} />
            ))}
          </div>
          <div className="demo-pot">
            <Glyph size={18} />
            {broken ? `+${pot.toLocaleString('en-US')}` : pot.toLocaleString('en-US')}
          </div>
          {broken && <div className="demo-shards" aria-hidden="true">{Array.from({ length: 8 }).map((_, i) => <span key={i} style={{ ['--i' as string]: i }} />)}</div>}
        </div>
        <div className="demo-roll">
          <div className="bar">
            <span className="seg gold" style={{ width: '55%' }}>
              55
            </span>
            <span className="seg ice" style={{ width: '20%' }}>
              20
            </span>
            <span className="seg ember" style={{ width: '25%' }}>
              25
            </span>
            <i className="marker" style={{ left: rolled ? `${o.at}%` : '0%', opacity: rolled ? 1 : 0 }} />
          </div>
          <div className="bar-labels">
            <span>Jackpot</span>
            <span>Refreeze</span>
            <span>Fault line</span>
          </div>
        </div>
      </div>
      <p className="demo-status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}

/** Illustration: one world object queues every strike; one object per block lets them land together. */
export function Parallel() {
  return (
    <div className="par">
      <figure className="par-card">
        <div className="par-art queue" aria-hidden="true">
          <div className="world" />
          {Array.from({ length: 6 }).map((_, i) => (
            <span key={i} className="tx" style={{ ['--i' as string]: i }} />
          ))}
        </div>
        <figcaption>
          <b>One world object</b>
          <span>Every strike writes the same object, so the whole game waits in a single line.</span>
        </figcaption>
      </figure>
      <figure className="par-card ours">
        <div className="par-art spread" aria-hidden="true">
          {Array.from({ length: 24 }).map((_, i) => (
            <span key={i} className="blk" style={{ animationDelay: `${((i * 7) % 12) * 0.2}s` }} />
          ))}
        </div>
        <figcaption>
          <b>One object per block</b>
          <span>Strikes on different blocks touch different objects and settle side by side. Only players fighting over the same block wait.</span>
        </figcaption>
      </figure>
    </div>
  );
}
