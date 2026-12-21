// End-to-end check against testnet: a fresh guest with zero SUI onboards and strikes a block,
// with every transaction paid by the sponsor. Run: node --env-file=.env.local scripts/e2e-strike.ts
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { fromBase64 } from '@mysten/sui/utils';
import { sponsor } from '../lib/sponsor.ts';
import { findMiner, makeClient, onboardTx, readGlacier, recentEvents, strikeTx, suiBalance, tlofiBalance } from '../lib/thaw.ts';

const client = makeClient();
const guest = new Ed25519Keypair();
const addr = guest.toSuiAddress();

async function run(label: string, tx: import('@mysten/sui/transactions').Transaction) {
  tx.setSender(addr);
  const kind = await tx.build({ client, onlyTransactionKind: true });
  const { bytes, sponsorSignature } = await sponsor(client, Buffer.from(kind).toString('base64'), addr);
  const raw = fromBase64(bytes);
  const { signature } = await guest.signTransaction(raw);
  const res = await client.core.executeTransaction({ transaction: raw, signatures: [signature, sponsorSignature], include: { effects: true } });
  if (res.$kind !== 'Transaction' || !res.Transaction.status.success) throw new Error(`${label} failed: ${JSON.stringify(res, (_, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400)}`);
  await client.core.waitForTransaction({ digest: res.Transaction.digest });
  console.log(label, 'ok', res.Transaction.digest);
}

console.log('guest', addr, 'SUI', await suiBalance(client, addr));
await run('onboard', onboardTx(true));
const miner = await findMiner(client, addr);
console.log('miner', miner?.id, 'tLOFI', await tlofiBalance(client, addr));
const state = await readGlacier(client);
const target = state.blocks.find((b) => !b.broken)!;
console.log('target', target.x, target.y, 'hp', target.hp);
await run('strike', strikeTx(target.id, miner!.id, state.fee));
const after = (await readGlacier(client)).blocks.find((b) => b.id === target.id)!;
console.log('after hp', after.hp, 'pot', after.pot, 'broken', after.broken, 'guest SUI', await suiBalance(client, addr));
console.log((await recentEvents(client, 3)).map((e) => e.kind));
