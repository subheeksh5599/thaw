// Players and how their transactions are sent. A guest is a key kept in this browser; a wallet is in wallet.ts.
// Either way the THAW sponsor pays the gas.
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import type { Transaction } from '@mysten/sui/transactions';
import { fromBase64, toBase64 } from '@mysten/sui/utils';
import { type Client, findCharges, findMiner, moveTx, tlofiBalance } from './thaw.ts';

const KEY = 'thaw.guest.v1';

export function loadGuest(): Ed25519Keypair | null {
  if (typeof window === 'undefined') return null;
  const s = window.localStorage.getItem(KEY);
  return s ? Ed25519Keypair.fromSecretKey(s) : null;
}

export function createGuest(): Ed25519Keypair {
  const kp = new Ed25519Keypair();
  window.localStorage.setItem(KEY, kp.getSecretKey());
  return kp;
}

/** Replace this browser's guest with a backed-up key. */
export function importGuest(secret: string): Ed25519Keypair {
  const kp = (() => {
    try {
      return Ed25519Keypair.fromSecretKey(secret.trim());
    } catch {
      throw new Error('That is not a Sui private key. It starts with suiprivkey1.');
    }
  })();
  window.localStorage.setItem(KEY, kp.getSecretKey());
  return kp;
}

/** What a guest could bring to a wallet, or null if there is nothing. */
export async function guestLuggage(client: Client, guest: string) {
  const [miner, charges, coins] = await Promise.all([findMiner(client, guest), findCharges(client, guest), tlofiBalance(client, guest)]);
  return miner || charges.length || coins > 0n ? { miner, charges, coins } : null;
}

/** Move the guest's miner, coins and charges to a wallet. A wallet that already has a miner keeps its own. */
export async function moveGuest(client: Client, guest: Ed25519Keypair, wallet: string) {
  const [bag, own] = await Promise.all([guestLuggage(client, guest.toSuiAddress()), findMiner(client, wallet)]);
  if (!bag) throw new Error('This guest has nothing left to move.');
  if (bag.miner && !own && bag.miner.frozenUntilMs > Date.now()) throw new Error('Your guest miner is frozen. Try again in a few seconds.');
  const minerId = own ? undefined : bag.miner?.id;
  if (!minerId && bag.coins === 0n && !bag.charges.length) throw new Error('Your wallet already has a miner, and this guest has nothing else to move.');
  const { digest } = await executeSponsored(client, guestPlayer(guest), moveTx(wallet, { minerId, coins: bag.coins, charges: bag.charges }));
  await client.core.waitForTransaction({ digest });
  return { digest, movedMiner: Boolean(minerId) };
}

/** Whoever signs: a guest key or a connected wallet. */
export type Player = { kind: 'guest' | 'wallet'; address: string; sign: (bytes: Uint8Array) => Promise<string> };

export function guestPlayer(kp: Ed25519Keypair): Player {
  return { kind: 'guest', address: kp.toSuiAddress(), sign: async (bytes) => (await kp.signTransaction(bytes)).signature };
}

export type ExecResult = { digest: string };

/** Build the kind locally, get the sponsor to wrap and sign it, sign as the player, execute. */
export async function executeSponsored(client: Client, player: Player, tx: Transaction): Promise<ExecResult> {
  const sender = player.address;
  tx.setSender(sender);
  const kind = await tx.build({ client, onlyTransactionKind: true }).catch((e: Error) => {
    throw new Error(explainAbort(e.message));
  });
  const r = await fetch('/api/sponsor', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: toBase64(kind), sender }),
  });
  const body = (await r.json()) as { bytes?: string; sponsorSignature?: string; error?: string };
  if (!r.ok || !body.bytes || !body.sponsorSignature) throw new Error(explainAbort(body.error ?? `sponsor failed (${r.status})`));
  const bytes = fromBase64(body.bytes);
  const signature = await player.sign(bytes).catch((e: Error) => {
    if (/reject|denied|declin|cancel|closed/i.test(e.message)) throw new Error('You declined it in your wallet. Nothing was sent.');
    throw e;
  });
  const res = await client.core.executeTransaction({
    transaction: bytes,
    signatures: [signature, body.sponsorSignature],
    include: { effects: true },
  });
  if (res.$kind !== 'Transaction' || !res.Transaction.status.success) {
    const err = res.$kind === 'Transaction' ? res.Transaction.status.error : res.FailedTransaction?.status.error;
    throw new Error(explainAbort(JSON.stringify(err ?? 'transaction failed')));
  }
  return { digest: res.Transaction.digest };
}

const ABORTS: Record<string, string> = {
  '2': 'That block is already broken.',
  '3': 'You are frozen. Wait for the thaw.',
  '4': 'The strike fee just changed. Try again.',
  '5': 'That block is not next to the fault line.',
  '9': 'That block is still standing.',
  '10': 'This hole is too fresh. Snow holds one minute after the break.',
  '11': 'THAW was just upgraded. Reload the page.',
  '12': 'THAW is paused right now. Try again later.',
  '13': 'That address already has a miner.',
};

export function explainAbort(raw: string): string {
  // e.g. "MoveAbort in 3rd command, abort code: 10" or {"abortCode":"10"}. Never read the command index as the code.
  const m = raw.match(/abort\s*code"?\s*:?\s*"?(\d+)/i);
  if (m && ABORTS[m[1]]) return ABORTS[m[1]];
  if (/ObjectVersionUnavailable|equivocat|lock/i.test(raw)) return 'Someone hit that block at the same moment. Try again.';
  return raw.length > 160 ? `${raw.slice(0, 160)}…` : raw;
}
