// Rasterise the logo, icons and share card from public/brand/*.svg.
// Run from web/ after draw.py: node scripts/art/export.mjs
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const svg = (n) => readFileSync(new URL(`../../public/brand/${n}`, import.meta.url));
const out = (p) => new URL(`../../${p}`, import.meta.url).pathname;
const clear = { r: 0, g: 0, b: 0, alpha: 0 };
const png = (n, w, h) => sharp(svg(n), { density: 300 }).resize(w, h, { fit: 'contain', background: clear }).png();

await png('icon.svg', 1024, 1024).toFile(out('public/brand/logo-1024.png'));
await png('mark-small.svg', 64, 64).toFile(out('app/icon.png'));
await png('icon.svg', 180, 180).toFile(out('app/apple-icon.png'));

const card = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#a9dcf7"/><stop offset="1" stop-color="#e4f5fd"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#s)"/>
  <path d="M-10 560Q200 520 420 552T820 540T1210 556V640H-10Z" fill="#fff" stroke="#10243a" stroke-width="8"/>
</svg>`;
await sharp(Buffer.from(card))
  .composite([
    { input: await png('wordmark.svg', 640, 320).toBuffer(), left: 60, top: 130 },
    { input: await png('miner.svg', 540, 560).toBuffer(), left: 640, top: 16 },
  ])
  .png()
  .toFile(out('app/opengraph-image.png'));
