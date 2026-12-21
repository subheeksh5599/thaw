'use client';

import { useEffect, useRef } from 'react';
import { GLACIER_ID } from '@/lib/deployment.ts';

/**
 * Hero art: a field of ice tiles where random blocks take hits, crack and break,
 * the way the live glacier does. Seeded from the deployed glacier's object id.
 */
export function Field() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let seed = 0;
    for (let i = 2; i < GLACIER_ID.length; i++) seed = (seed * 33 + GLACIER_ID.charCodeAt(i)) >>> 0;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const S = 34;
    const G = 6;
    type Tile = { hp: number; max: number; hit: number; kind: number; broke: number; pot: number };
    let cols = 0;
    let rows = 0;
    let tiles: Tile[] = [];
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      cols = Math.ceil(w / (S + G)) + 1;
      rows = Math.ceil(h / (S + G)) + 1;
      tiles = Array.from({ length: cols * rows }, (_, i) => {
        const max = 2 + Math.floor((Math.floor(i / cols) / rows) * 4);
        return { hp: max, max, hit: -1e9, kind: -1, broke: -1e9, pot: rand() };
      });
    };
    resize();
    window.addEventListener('resize', resize);

    let raf = 0;
    let last = 0;
    const draw = (t: number) => {
      if (!reduce && t - last > 140) {
        last = t;
        // a few strikes land at once, on different blocks
        for (let k = 0; k < 3; k++) {
          const tile = tiles[Math.floor(rand() * tiles.length)];
          if (!tile || tile.hp === 0) continue;
          tile.hp -= 1;
          tile.hit = t;
          if (tile.hp === 0) {
            const r = rand() * 100;
            tile.kind = r < 55 ? 0 : r < 75 ? 1 : 2;
            tile.broke = t;
            if (tile.kind === 1) tile.hp = tile.max;
          }
        }
        // broken blocks refreeze slowly so the field never empties
        for (const tile of tiles) if (tile.hp === 0 && t - tile.broke > 9000) Object.assign(tile, { hp: tile.max, kind: -1 });
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const tile = tiles[y * cols + x];
          const px = x * (S + G);
          const py = y * (S + G);
          const sinceHit = t - tile.hit;
          const sinceBreak = t - tile.broke;
          const shake = sinceHit < 220 ? Math.sin(sinceHit / 18) * 1.4 : 0;
          if (tile.hp === 0) {
            ctx.strokeStyle = 'rgba(240,238,233,0.06)';
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(px + 0.5, py + 0.5, S - 1, S - 1);
            ctx.setLineDash([]);
          } else {
            const glow = tile.pot > 0.86 ? 0.07 : 0.025;
            ctx.fillStyle = `rgba(159,227,255,${glow})`;
            ctx.fillRect(px + shake, py, S, S);
            ctx.strokeStyle = sinceHit < 400 ? 'rgba(240,238,233,0.55)' : 'rgba(240,238,233,0.13)';
            ctx.strokeRect(px + shake + 0.5, py + 0.5, S - 1, S - 1);
            for (let i = 0; i < tile.max; i++) {
              ctx.fillStyle = i < tile.hp ? 'rgba(159,227,255,0.55)' : 'rgba(240,238,233,0.1)';
              ctx.fillRect(px + shake + 5 + i * 5, py + 5, 3, 3);
            }
            if (tile.pot > 0.86) {
              ctx.fillStyle = 'rgba(232,193,95,0.55)';
              ctx.fillRect(px + shake + S - 9, py + S - 8, 4, 4);
            }
          }
          if (sinceBreak < 1400) {
            const a = 1 - sinceBreak / 1400;
            const c = tile.kind === 0 ? '232,193,95' : tile.kind === 1 ? '159,227,255' : '255,138,76';
            ctx.fillStyle = `rgba(${c},${0.55 * a})`;
            ctx.fillRect(px, py, S, S);
            if (tile.kind === 2) {
              ctx.strokeStyle = `rgba(255,138,76,${0.35 * a})`;
              ctx.strokeRect(px - S - G + 0.5, py - S - G + 0.5, S * 3 + G * 2 - 1, S * 3 + G * 2 - 1);
            }
          }
        }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={ref} className="field" aria-hidden="true" />;
}
