// Sui wallet connection (Wallet Standard): extensions register themselves, Slush also works without one.
import { createDAppKit } from '@mysten/dapp-kit-react';
import { Transaction } from '@mysten/sui/transactions';
import { fromBase64, toBase64 } from '@mysten/sui/utils';
import { NETWORK } from './deployment.ts';
import type { Player } from './guest.ts';
import { makeClient } from './thaw.ts';

export const dAppKit = createDAppKit({
  networks: [NETWORK],
  createClient: () => makeClient(),
  slushWalletConfig: { appName: 'THAW' },
});

/** A connected wallet as a player. It signs the same bytes the gas sponsor signed, or nothing is sent. */
export function walletPlayer(address: string): Player {
  return {
    kind: 'wallet',
    address,
    async sign(bytes) {
      const signed = await dAppKit.signTransaction({ transaction: Transaction.from(bytes) });
      if (toBase64(fromBase64(signed.bytes)) !== toBase64(bytes)) {
        throw new Error('Your wallet changed the transaction, so the gas sponsor cannot pay for it. Nothing was sent.');
      }
      return signed.signature;
    },
  };
}
