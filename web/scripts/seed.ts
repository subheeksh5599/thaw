// Freeze tLOFI into random blocks so the glacier starts with pockets worth mining.
// Run: node --env-file=.env.local scripts/seed.ts [count]
import { Transaction } from '@mysten/sui/transactions';
import { FAUCET_ID, PACKAGE_ID } from '../lib/deployment.ts';
import { loadSponsor } from '../lib/sponsor.ts';
import { makeClient, readGlacier } from '../lib/thaw.ts';

const client = makeClient();
const admin = loadSponsor();
const count = Number(process.argv[2] ?? 40);
const state = await readGlacier(client);
const alive = state.blocks.filter((b) => !b.broken);
const picks = alive.sort(() => Math.random() - 0.5).slice(0, count);

// deeper blocks hide bigger pockets: 1k-6k at the top, up to ~30k at the bottom
const amounts = picks.map((b) => {
  const base = 1000 + b.y * 2500;
  return Math.round(base + Math.random() * base * 1.5);
});
const tx = new Transaction();
const claims = Math.ceil(amounts.reduce((a, b) => a + b, 0) / 100_000) + 1;
const coins = Array.from({ length: claims }, () =>
  tx.moveCall({ target: `${PACKAGE_ID}::tlofi::claim`, arguments: [tx.object(FAUCET_ID)] }),
);
const [main, ...rest] = coins;
if (rest.length) tx.mergeCoins(main, rest);
let total = 0;
for (const [i, b] of picks.entries()) {
  const amt = amounts[i];
  total += amt;
  const [part] = tx.splitCoins(main, [BigInt(amt) * 1_000_000_000n]);
  tx.moveCall({ target: `${PACKAGE_ID}::glacier::seed`, arguments: [tx.object(b.id), part] });
}
tx.transferObjects([main], admin.toSuiAddress());
tx.setGasBudget(500_000_000);
const res = await client.signAndExecuteTransaction({ transaction: tx, signer: admin, include: { effects: true } });
if (res.$kind !== 'Transaction' || !res.Transaction.status.success) throw new Error(JSON.stringify(res).slice(0, 500));
console.log(`seeded ${picks.length} blocks with ${total.toLocaleString()} tLOFI`, res.Transaction.digest);
