// Server-side gas sponsorship. Only THAW calls are paid for.
import { decodeSuiPrivateKey } from '@mysten/sui/cryptography';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { fromBase64, normalizeStructTag, toBase64 } from '@mysten/sui/utils';
import { COIN_PACKAGE_ID, COIN_TYPE, PACKAGE_ID } from './deployment.ts';
import { type Client, MOVE_CHARGES } from './thaw.ts';

const GAS_BUDGET = 20_000_000n; // 0.02 SUI cap per transaction; real ones cost up to 0.005
/** Functions the sponsor pays for, and how often each may appear in one transaction. */
const ALLOWED: Record<string, number> = {
  [`${COIN_PACKAGE_ID}::tlofi::claim_to_sender`]: 1,
  ...Object.fromEntries(['join', 'strike', 'blast2', 'blast3', 'blast4', 'regrow', 'move_miner', 'move_coins'].map((f) => [`${PACKAGE_ID}::glacier::${f}`, 1])),
  [`${PACKAGE_ID}::glacier::move_charge`]: MOVE_CHARGES,
};

const FRAMEWORK = `0x${'2'.padStart(64, '0')}`;
/** What the SDK adds when it gathers the exact amount from a player's coins. Sponsored for tLOFI only. */
const COIN_HELPERS: Record<string, number> = {
  [`${FRAMEWORK}::coin::destroy_zero`]: 1,
  [`${FRAMEWORK}::coin::redeem_funds`]: 1,
  [`${FRAMEWORK}::coin::into_balance`]: 1,
  [`${FRAMEWORK}::coin::send_funds`]: 1,
  [`${FRAMEWORK}::balance::redeem_funds`]: 1,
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
        const key = `${c.MoveCall.package}::${c.MoveCall.module}::${c.MoveCall.function}`;
        const types = c.MoveCall.typeArguments;
        const helper = Object.hasOwn(COIN_HELPERS, key) && types.length === 1 && normalizeStructTag(types[0]) === normalizeStructTag(COIN_TYPE);
        const max = Object.hasOwn(ALLOWED, key) ? ALLOWED[key] : helper ? COIN_HELPERS[key] : 0;
        if (!max) throw new Error(`call not sponsored: ${key}`);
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
