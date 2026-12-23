// Server-side gas sponsorship. Only THAW calls are paid for.
import { decodeSuiPrivateKey } from '@mysten/sui/cryptography';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { fromBase64, toBase64 } from '@mysten/sui/utils';
import { PACKAGE_ID } from './deployment.ts';
import type { Client } from './thaw.ts';

const GAS_BUDGET = 20_000_000n; // 0.02 SUI cap per transaction; real ones cost up to 0.005
const ALLOWED = new Set([
  'tlofi::claim_to_sender',
  'glacier::join',
  'glacier::strike',
  'glacier::blast2',
  'glacier::blast3',
  'glacier::blast4',
  'glacier::regrow',
]);

/** The website uses THAW_SPONSOR_KEY, a small capped wallet. Scripts and the keeper use SPONSOR_SECRET_KEY. */
export function loadSponsor(secret = process.env.THAW_SPONSOR_KEY ?? process.env.SPONSOR_SECRET_KEY): Ed25519Keypair {
  if (!secret) throw new Error('SPONSOR_SECRET_KEY is not set');
  return Ed25519Keypair.fromSecretKey(decodeSuiPrivateKey(secret).secretKey);
}

/** Throws unless every command is a THAW move call or a coin split/merge of the sender's own coins. */
export function assertThawOnly(tx: Transaction) {
  const { commands } = tx.getData();
  if (commands.length === 0 || commands.length > 12) throw new Error('unexpected command count');
  for (const c of commands) {
    switch (c.$kind) {
      case 'MoveCall': {
        const pkg = c.MoveCall.package;
        const key = `${c.MoveCall.module}::${c.MoveCall.function}`;
        if (pkg !== PACKAGE_ID || !ALLOWED.has(key)) throw new Error(`call not sponsored: ${pkg}::${key}`);
        break;
      }
      case 'SplitCoins':
      case 'MergeCoins':
        if (c.$kind === 'SplitCoins' && c.SplitCoins.coin.$kind === 'GasCoin') throw new Error('gas coin cannot be split');
        if (c.$kind === 'MergeCoins' && c.MergeCoins.destination.$kind === 'GasCoin') throw new Error('gas coin cannot be used');
        break;
      case '$Intent':
        // coinWithBalance intents resolve to splits of the sender's coins
        break;
      default:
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
  // building simulates it, so a transaction that would fail is never signed or paid for
  const bytes = await tx.build({ client });
  const { signature } = await keypair.signTransaction(bytes);
  return { bytes: toBase64(bytes), sponsorSignature: signature };
}
