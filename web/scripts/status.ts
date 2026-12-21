// Print live glacier figures for the README status table. Run: node scripts/status.ts
import { makeClient, readGlacier, toTlofi } from '../lib/thaw.ts';

const s = await readGlacier(makeClient());
const alive = s.blocks.filter((b) => !b.broken);
const strikes = s.blocks.reduce((n, b) => n + b.strikes, 0);
const refreezes = s.blocks.reduce((n, b) => n + b.refreezes, 0);
const frozen = alive.reduce((n, b) => n + b.pot, 0n);
console.log(`blocks ${s.blocks.length} · standing ${alive.length} · broken ${s.blocks.length - alive.length}`);
console.log(`strikes recorded on blocks ${strikes} · refreezes ${refreezes}`);
console.log(`tLOFI frozen in standing blocks ${Math.round(toTlofi(frozen)).toLocaleString()}`);
console.log(`read at ${new Date().toISOString()}`);
