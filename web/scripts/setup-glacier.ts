// Create a glacier after publishing the package: 16 x 10 blocks, played with the coin in COIN_TYPE.
// Run: node --env-file=.env.local scripts/setup-glacier.ts <package> <admin cap>
import { Transaction } from '@mysten/sui/transactions';
import { COIN_TYPE } from '../lib/deployment.ts';
import { loadSponsor } from '../lib/sponsor.ts';
import { makeClient } from '../lib/thaw.ts';

const [pkg, cap] = process.argv.slice(2);
if (!pkg || !cap) throw new Error('usage: setup-glacier.ts <package> <admin cap>');
const [W, H, FEE] = [16, 10, 100_000_000_000n];
const client = makeClient();
const admin = loadSponsor();

async function run(tx: Transaction) {
  const r = await client.signAndExecuteTransaction({ transaction: tx, signer: admin, include: { effects: true, events: true } });
  if (r.$kind !== 'Transaction' || !r.Transaction.status.success) throw new Error(JSON.stringify(r).slice(0, 500));
  await client.core.waitForTransaction({ digest: r.Transaction.digest });
  return r.Transaction;
}

const create = new Transaction();
create.moveCall({ target: `${pkg}::glacier::create_glacier`, typeArguments: [COIN_TYPE], arguments: [create.object(cap), create.pure.u64(W), create.pure.u64(H), create.pure.u64(FEE)] });
const made = await run(create);
const ev = made.events!.find((e) => e.eventType.endsWith('::GlacierCreated'))!.json as { glacier: string; registry: string };
const carve = new Transaction();
for (let y = 0; y < H; y++) carve.moveCall({ target: `${pkg}::glacier::carve_row`, typeArguments: [COIN_TYPE], arguments: [carve.object(cap), carve.object(ev.glacier), carve.pure.u64(y)] });
const carved = await run(carve);
console.log({ package: pkg, glacier: ev.glacier, registry: ev.registry, create: made.digest, carve: carved.digest });
