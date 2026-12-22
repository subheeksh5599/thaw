// Pack every open hole with snow, paid from the tLOFI faucet. Holes younger than a minute are left for the next run.
// Run: node --env-file=.env.local scripts/regrow.ts
import { Transaction } from '@mysten/sui/transactions';
import { FAUCET_ID, PACKAGE_ID } from '../lib/deployment.ts';
import { loadSponsor } from '../lib/sponsor.ts';
import { makeClient, readGlacier } from '../lib/thaw.ts';

const client = makeClient();
const admin = loadSponsor();
const state = await readGlacier(client);
const holes = state.blocks.filter((b) => b.broken);
const BATCH = 40;
let done = 0;
for (let i = 0; i < holes.length; i += BATCH) {
  const batch = holes.slice(i, i + BATCH);
  const tx = new Transaction();
  const snow = tx.moveCall({ target: `${PACKAGE_ID}::tlofi::claim`, arguments: [tx.object(FAUCET_ID)] });
  const fees = tx.splitCoins(snow, batch.map(() => state.fee));
  batch.forEach((b, k) => {
    tx.moveCall({ target: `${PACKAGE_ID}::glacier::regrow`, arguments: [tx.object(b.id), fees[k], tx.object.clock()] });
  });
  tx.transferObjects([snow], admin.toSuiAddress());
  const res = await client.signAndExecuteTransaction({ transaction: tx, signer: admin, include: { effects: true } });
  if (res.$kind !== 'Transaction' || !res.Transaction.status.success) {
    // one fresh hole aborts the whole batch, so report it and carry on with the rest
    console.log(`batch at ${i} did not land. Wait a minute and run again.`);
    continue;
  }
  await client.core.waitForTransaction({ digest: res.Transaction.digest });
  done += batch.length;
  console.log(`regrew ${batch.length}`, res.Transaction.digest);
}
console.log(`${done} of ${holes.length} holes packed`);
