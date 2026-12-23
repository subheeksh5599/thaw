// Freeze tLOFI into random blocks by hand. The keeper does this on its own in production.
// Run: node --env-file=.env.local scripts/seed.ts [count]
import { loadSponsor } from '../lib/sponsor.ts';
import { makeClient, readGlacier } from '../lib/thaw.ts';
import { seedPots } from '../lib/upkeep.ts';

const client = makeClient();
const { blocks } = await readGlacier(client);
const r = await seedPots(client, loadSponsor(), blocks, Number(process.argv[2] ?? 40));
console.log(r ? `seeded ${r.count} blocks with ${r.total.toLocaleString()} tLOFI ${r.digest}` : 'no standing blocks');
