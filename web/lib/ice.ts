// Geometry for the drawn glacier. Pure functions: the same (x, y) always gives the same jagged block.
export const CELL_W = 100;
export const CELL_H = 80;

type P = [number, number];

function hash(a: number, b: number, c: number) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const jit = (a: number, b: number, c: number, amp: number) => (hash(a, b, c) - 0.5) * 2 * amp;

/** Height of the glacier's top edge at a column line, relative to the sky line. */
export function ridge(x: number, width: number) {
  const t = x / width;
  return Math.round(-34 * Math.sin(t * Math.PI) - 13 * Math.sin(t * 11 + 1) + 7 * Math.sin(t * 23));
}

function corner(x: number, y: number, w: number, h: number): P {
  const edgeX = x === 0 || x === w;
  const edgeY = y === 0 || y === h;
  // the ridge bends the upper rows and fades out with depth
  const bend = ridge(x, w) * Math.max(0, 1 - y / 5);
  return [x * CELL_W + (edgeX ? 0 : jit(x, y, 1, 11)), y * CELL_H + bend + (edgeY ? 0 : jit(x, y, 2, 9))];
}

function between(a: P, b: P, k1: number, k2: number, k3: number): P {
  const t = 0.5 + jit(k1, k2, k3, 0.14);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const n = jit(k1, k2, k3 + 7, 5);
  const len = Math.hypot(dx, dy) || 1;
  return [a[0] + dx * t - (dy / len) * n, a[1] + dy * t + (dx / len) * n];
}

export type Shape = {
  outline: string;
  top: string;
  left: string;
  right: string;
  bottom: string;
  glint: string;
  /** centre of the block */
  c: P;
  snow: string | null;
  cracks: string[];
};

const s = (pts: P[]) => `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}Z`;
const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function shapeOf(x: number, y: number, w: number, h: number): Shape {
  const a = corner(x, y, w, h);
  const b = corner(x + 1, y, w, h);
  const c = corner(x + 1, y + 1, w, h);
  const d = corner(x, y + 1, w, h);
  // edge midpoints are keyed by the edge, so neighbours share them and never leave a gap
  const ab = between(a, b, x, y, 20);
  const bc = between(b, c, x + 1, y, 40);
  const dc = between(d, c, x, y + 1, 20);
  const ad = between(a, d, x, y, 40);
  const mid: P = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4];
  const k = 0.2;
  const [ia, ib, ic, id] = [mix(a, mid, k + 0.04), mix(b, mid, k + 0.04), mix(c, mid, k), mix(d, mid, k)];

  let snow: string | null = null;
  if (y === 0) {
    const drop = (i: number) => 13 + hash(x, i, 90) * 15;
    const n = 4;
    let p = `M${a[0].toFixed(1)} ${(a[1] + 6).toFixed(1)}`;
    for (let i = 0; i < n; i++) {
      const from = mix(a, b, i / n);
      const to = mix(a, b, (i + 1) / n);
      p += `Q${((from[0] + to[0]) / 2).toFixed(1)} ${((from[1] + to[1]) / 2 + 6 + drop(i)).toFixed(1)} ${to[0].toFixed(1)} ${(to[1] + 6).toFixed(1)}`;
    }
    p += `L${b[0].toFixed(1)} ${(b[1] - 9).toFixed(1)}Q${ab[0].toFixed(1)} ${(Math.min(a[1], b[1], ab[1]) - 17).toFixed(1)} ${a[0].toFixed(1)} ${(a[1] - 9).toFixed(1)}Z`;
    snow = p;
  }

  // up to four cracks, one more for every hit taken, each running from an edge to near the middle
  const starts: P[] = [ab, bc, dc, ad];
  const cracks = starts
    .map((st, i) => ({ st, i, r: hash(x, y, 60 + i) }))
    .sort((p, q) => p.r - q.r)
    .map(({ st, i }) => {
      const end: P = [mid[0] + jit(x, y, 70 + i, 9), mid[1] + jit(x, y, 80 + i, 7)];
      const p1 = mix(st, end, 0.36);
      const p2 = mix(st, end, 0.68);
      const e1: P = [p1[0] + jit(x, y, 91 + i, 9), p1[1] + jit(x, y, 95 + i, 9)];
      const e2: P = [p2[0] + jit(x, y, 101 + i, 9), p2[1] + jit(x, y, 105 + i, 9)];
      const twig: P = [e1[0] + jit(x, y, 111 + i, 17), e1[1] + jit(x, y, 115 + i, 13)];
      return `M${st.map((v) => v.toFixed(1)).join(' ')}L${e1.map((v) => v.toFixed(1)).join(' ')}L${e2.map((v) => v.toFixed(1)).join(' ')}L${end.map((v) => v.toFixed(1)).join(' ')}M${e1.map((v) => v.toFixed(1)).join(' ')}L${twig.map((v) => v.toFixed(1)).join(' ')}`;
    });

  const g0 = mix(ia, ib, 0.1);
  const g1 = mix(ia, ib, 0.26);
  const g2 = mix(ia, id, 0.62);
  const g3 = mix(ia, id, 0.3);
  return {
    outline: s([a, ab, b, bc, c, dc, d, ad]),
    top: s([a, ab, b, ib, ia]),
    left: s([a, ia, id, d, ad]),
    right: s([b, bc, c, ic, ib]),
    bottom: s([d, id, ic, c, dc]),
    glint: s([g0, g1, g2, g3]),
    c: mid,
    snow,
    cracks,
  };
}

/** The whole mass, used as the dark cavern you see through broken blocks. */
export function silhouette(w: number, h: number) {
  const pts: P[] = [];
  for (let x = 0; x < w; x++) pts.push(corner(x, 0, w, h), between(corner(x, 0, w, h), corner(x + 1, 0, w, h), x, 0, 20));
  for (let y = 0; y < h; y++) pts.push(corner(w, y, w, h), between(corner(w, y, w, h), corner(w, y + 1, w, h), w, y, 40));
  for (let x = w; x > 0; x--) pts.push(corner(x, h, w, h), between(corner(x - 1, h, w, h), corner(x, h, w, h), x - 1, h, 20));
  for (let y = h; y > 0; y--) pts.push(corner(0, y, w, h), between(corner(0, y - 1, w, h), corner(0, y, w, h), 0, y - 1, 40));
  return s(pts);
}

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export function blend(a: string, b: string, t: number) {
  const [p, q] = [hex(a), hex(b)];
  return `#${p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Ice darkens with depth. Kept light enough at the bottom for ink text to stay readable. */
export function iceColors(y: number, h: number) {
  const t = h > 1 ? y / (h - 1) : 0;
  const base = blend('#c4eafb', '#6ab6e6', t);
  return { base, light: blend(base, '#ffffff', 0.62), soft: blend(base, '#ffffff', 0.28), dark: blend(base, '#2467a6', 0.24), deep: blend(base, '#2467a6', 0.42) };
}
