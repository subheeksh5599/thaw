// Glacier upkeep, used by the keeper and by the manual scripts: refill pots, pack holes, move gas money.
import type { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction, coinWithBalance } from '@mysten/sui/transactions';
import { COIN_PACKAGE_ID, COIN_TYPE, FAUCET_ID, GLACIER_ID, PACKAGE_ID } from './deployment.ts';
import type { Block, Client } from './thaw.ts';

async function run(client: Client, signer: Ed25519Keypair, tx: Transaction) {
  const res = await client.signAndExecuteTransaction({ transaction: tx, signer, include: { effects: true } });
  if (res.$kind !== 'Transaction' || !res.Transaction.status.success) throw new Error(JSON.stringify(res).slice(0, 300));
  await client.core.waitForTransaction({ digest: res.Transaction.digest });
  return res.Transaction.digest;
}

/** Freeze faucet tLOFI into random standing blocks. Deeper blocks get more: 1k-2.5k at the top, up to ~60k at the bottom. */
export async function seedPots(client: Client, signer: Ed25519Keypair, blocks: Block[], count: number) {
  const picks = blocks.filter((b) => !b.broken).sort(() => Math.random() - 0.5).slice(0, count);
  if (!picks.length) return null;
  const amounts = picks.map((b) => {
    const base = 1000 + b.y * 2500;
    return Math.round(base + Math.random() * base * 1.5);
  });
  const total = amounts.reduce((a, b) => a + b, 0);
  const tx = new Transaction();
  const [main, ...rest] = Array.from({ length: Math.ceil(total / 100_000) }, () =>
    tx.moveCall({ target: `${COIN_PACKAGE_ID}::tlofi::claim`, arguments: [tx.object(FAUCET_ID)] }),
  );
  if (rest.length) tx.mergeCoins(main, rest);
  picks.forEach((b, i) => {
    const [part] = tx.splitCoins(main, [BigInt(amounts[i]) * 1_000_000_000n]);
    tx.moveCall({ target: `${PACKAGE_ID}::glacier::seed`, typeArguments: [COIN_TYPE], arguments: [tx.object(GLACIER_ID), tx.object(b.id), part] });
  });
  tx.transferObjects([main], signer.toSuiAddress());
  return { digest: await run(client, signer, tx), count: picks.length, total };
}

/** Pack up to 40 holes in one transaction. A hole younger than a minute aborts the whole batch. */
export async function packHoles(client: Client, signer: Ed25519Keypair, holes: Block[], fee: bigint) {
  const batch = holes.slice(0, 40);
  if (!batch.length) return null;
  const tx = new Transaction();
  const snow = tx.moveCall({ target: `${COIN_PACKAGE_ID}::tlofi::claim`, arguments: [tx.object(FAUCET_ID)] });
  const fees = tx.splitCoins(snow, batch.map(() => fee));
  batch.forEach((b, k) => {
    tx.moveCall({ target: `${PACKAGE_ID}::glacier::regrow`, typeArguments: [COIN_TYPE], arguments: [tx.object(GLACIER_ID), tx.object(b.id), fees[k], tx.object.clock()] });
  });
  tx.transferObjects([snow], signer.toSuiAddress());
  return { digest: await run(client, signer, tx), count: batch.length };
}

/** Send SUI into an address balance, not as a coin object: many sponsored transactions can then draw on it at once. */
export async function sendSui(client: Client, signer: Ed25519Keypair, to: string, mist: bigint) {
  const tx = new Transaction();
  tx.moveCall({ target: '0x2::coin::send_funds', typeArguments: ['0x2::sui::SUI'], arguments: [coinWithBalance({ balance: mist }), tx.pure.address(to)] });
  return run(client, signer, tx);
}
