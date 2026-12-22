// Players and how their transactions are sent. A guest is a key kept in this browser; a wallet is in wallet.ts.
// Either way the THAW sponsor pays the gas.
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import type { Transaction } from '@mysten/sui/transactions';
import { fromBase64, toBase64 } from '@mysten/sui/utils';
import type { Client } from './thaw.ts';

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

export function forgetGuest() {
  window.localStorage.removeItem(KEY);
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
  '4': 'Wrong strike fee.',
  '5': 'That block is not next to the fault line.',
  '9': 'That block is still standing.',
  '10': 'This hole is too fresh. Snow holds one minute after the break.',
};

export function explainAbort(raw: string): string {
  // e.g. "MoveAbort in 3rd command, abort code: 10" or {"abortCode":"10"}. Never read the command index as the code.
  const m = raw.match(/abort\s*code"?\s*:?\s*"?(\d+)/i);
  if (m && ABORTS[m[1]]) return ABORTS[m[1]];
  if (/ObjectVersionUnavailable|equivocat|lock/i.test(raw)) return 'Someone hit that block at the same moment. Try again.';
  return raw.length > 160 ? `${raw.slice(0, 160)}…` : raw;
}
