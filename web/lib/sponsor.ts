// Server-side gas sponsorship. Only THAW calls are paid for.
import { decodeSuiPrivateKey } from '@mysten/sui/cryptography';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { fromBase64, toBase64 } from '@mysten/sui/utils';
import { PACKAGE_ID } from './deployment.ts';
import type { Client } from './thaw.ts';

const GAS_BUDGET = 20_000_000n; // 0.02 SUI cap per transaction; real ones cost up to 0.005
/** Functions the sponsor pays for, and how often each may appear in one transaction. */
const ALLOWED: Record<string, number> = {
  'tlofi::claim_to_sender': 1,
  'glacier::join': 1,
  'glacier::strike': 1,
  'glacier::blast2': 1,
  'glacier::blast3': 1,
  'glacier::blast4': 1,
  'glacier::regrow': 1,
};

/** The website uses THAW_SPONSOR_KEY, a small capped wallet. Scripts and the keeper use SPONSOR_SECRET_KEY. */
export function loadSponsor(secret = process.env.THAW_SPONSOR_KEY ?? process.env.SPONSOR_SECRET_KEY): Ed25519Keypair {
  if (!secret) throw new Error('SPONSOR_SECRET_KEY is not set');
  return Ed25519Keypair.fromSecretKey(decodeSuiPrivateKey(secret).secretKey);
}

type Arg = { $kind: string };
const noGas = (args: Arg[]) => {
  if (args.some((a) => a.$kind === 'GasCoin')) throw new Error('gas coin cannot be used');
};

/**
 * Throws unless every command is an allowed THAW call or a split/merge of the sender's own coins.
 * The gas coin is the sponsor's money, so it may not appear anywhere: not as a source, a destination or an argument.
 */
export function assertThawOnly(tx: Transaction) {
  const { commands, inputs } = tx.getData();
  if (commands.length === 0 || commands.length > 12) throw new Error('unexpected command count');
  for (const i of inputs) {
    // an address-balance withdrawal can name the sponsor as the payer
    if (i.$kind === 'FundsWithdrawal' && i.FundsWithdrawal.withdrawFrom.$kind !== 'Sender') throw new Error('only the sender can pay');
  }
  const used: Record<string, number> = {};
  for (const c of commands) {
    switch (c.$kind) {
      case 'MoveCall': {
        const pkg = c.MoveCall.package;
        const key = `${c.MoveCall.module}::${c.MoveCall.function}`;
        const max = Object.hasOwn(ALLOWED, key) ? ALLOWED[key] : 0;
        if (pkg !== PACKAGE_ID || !max) throw new Error(`call not sponsored: ${pkg}::${key}`);
        used[key] = (used[key] ?? 0) + 1;
        if (used[key] > max) throw new Error(`too many calls to ${key}`);
        noGas(c.MoveCall.arguments);
        break;
      }
      case 'SplitCoins':
        noGas([c.SplitCoins.coin, ...c.SplitCoins.amounts]);
        break;
      case 'MergeCoins':
        noGas([c.MergeCoins.destination, ...c.MergeCoins.sources]);
        break;
      default:
        // includes $Intent: a real transaction kind has its intents resolved before it gets here
        throw new Error(`command not sponsored: ${c.$kind}`);
    }
  }
}

/** Wraps a transaction kind with the sponsor as gas owner and returns bytes plus the sponsor signature. */
export async function sponsor(client: Client, kindBase64: string, sender: string, keypair = loadSponsor()) {
  const tx = Transaction.fromKind(fromBase64(kindBase64));
  assertThawOnly(tx);
  tx.setSender(sender);
  tx.setGasOwner(keypair.toSuiAddress());
  tx.setGasBudget(GAS_BUDGET);
  const bytes = await tx.build({ client });
  // run it first: the sponsor never signs, or pays for, a transaction that would fail
  const sim = await client.core.simulateTransaction({ transaction: bytes, include: { effects: true } });
  if (sim.$kind !== 'Transaction' || !sim.Transaction.status.success) {
    const err = (sim.$kind === 'Transaction' ? sim.Transaction : sim.FailedTransaction)?.status.error;
    throw new Error(err?.message ?? 'this transaction would fail');
  }
  const { signature } = await keypair.signTransaction(bytes);
  return { bytes: toBase64(bytes), sponsorSignature: signature };
}
