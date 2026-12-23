// Pack every open hole with snow by hand. The keeper does this on its own in production.
// Run: node --env-file=.env.local scripts/regrow.ts
import { loadSponsor } from '../lib/sponsor.ts';
import { makeClient, readGlacier } from '../lib/thaw.ts';
import { packHoles } from '../lib/upkeep.ts';

const client = makeClient();
const { blocks, fee } = await readGlacier(client);
const holes = blocks.filter((b) => b.broken);
let done = 0;
for (let i = 0; i < holes.length; i += 40) {
  try {
    const r = await packHoles(client, loadSponsor(), holes.slice(i, i + 40), fee);
    done += r?.count ?? 0;
    console.log(`regrew ${r?.count}`, r?.digest);
  } catch {
    // one fresh hole aborts the whole batch, so report it and carry on with the rest
    console.log(`batch at ${i} did not land. Wait a minute and run again.`);
  }
}
console.log(`${done} of ${holes.length} holes packed`);
