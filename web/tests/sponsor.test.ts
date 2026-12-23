// Unit tests for the gas sponsor allowlist. Run: node --test tests/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Transaction } from '@mysten/sui/transactions';
import { PACKAGE_ID } from '../lib/deployment.ts';
import { explainAbort } from '../lib/guest.ts';
import { assertThawOnly } from '../lib/sponsor.ts';
import { blastTx, neighbours, onboardTx, parseEvent, regrowTx, strikeTx, type GlacierState } from '../lib/thaw.ts';

const ID = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;

test('sponsors onboarding: faucet claim and join', () => {
  assert.doesNotThrow(() => assertThawOnly(onboardTx(true)));
});

/** What the sponsor really receives: the coin intent already turned into merges and splits of the player's coins. */
function paid(tx: Transaction) {
  const d = tx.getData();
  const out = new Transaction();
  const coin = out.object(ID(77));
  out.mergeCoins(coin, [out.object(ID(78))]);
  const [fee] = out.splitCoins(coin, [100n]);
  const call = d.commands.find((c) => c.$kind === 'MoveCall')!.MoveCall!;
  out.moveCall({ target: `${call.package}::${call.module}::${call.function}`, arguments: [out.object(ID(1)), fee] });
  return out;
}

test('sponsors a strike paid with tLOFI', () => {
  assert.doesNotThrow(() => assertThawOnly(paid(strikeTx(ID(1), ID(2), 100n))));
});

test('refuses a coin intent that was never resolved', () => {
  assert.throws(() => assertThawOnly(strikeTx(ID(1), ID(2), 100n)), /Intent/);
});

test('sponsors a blast on 2, 3 or 4 neighbours', () => {
  const blocks = [ID(10), ID(11), ID(12), ID(13)].map((id, i) => ({ id, x: i, y: 0 }) as never);
  for (const k of [2, 3, 4]) assert.doesNotThrow(() => assertThawOnly(blastTx({ id: ID(9), x: 0, y: 0 }, blocks.slice(0, k), ID(2))));
});

test('sponsors packing a hole with snow', () => {
  assert.doesNotThrow(() => assertThawOnly(paid(regrowTx(ID(1), 100n))));
});

test('reads a Regrown event', () => {
  const e = parseEvent({ eventType: `${PACKAGE_ID}::glacier::Regrown`, transactionDigest: 'd', json: { x: '3', y: '4', by: ID(7), pot: '100' } });
  assert.deepEqual(e, { kind: 'regrown', digest: 'd', checkpoint: undefined, x: 3, y: 4, by: ID(7), pot: 100n });
});

test('explains aborts by their code, not by the command index', () => {
  assert.match(explainAbort("MoveAbort in 3rd command, abort code: 10, in '0x1::glacier::regrow'"), /too fresh/);
  assert.match(explainAbort('MoveAbort in 3rd command, abort code: 2, in ...'), /already broken/);
  assert.match(explainAbort('{"MoveAbort":{"abortCode":"3"}}'), /frozen/);
});

test('refuses a call into another package', () => {
  const tx = new Transaction();
  tx.moveCall({ target: `${ID(0xbad)}::glacier::strike`, arguments: [] });
  assert.throws(() => assertThawOnly(tx), /not sponsored/);
});

test('refuses a THAW function that is not on the list', () => {
  const tx = new Transaction();
  tx.moveCall({ target: `${PACKAGE_ID}::glacier::create_glacier`, arguments: [] });
  assert.throws(() => assertThawOnly(tx), /not sponsored/);
});

test('refuses draining the sponsor: transferring the gas coin', () => {
  const tx = new Transaction();
  tx.transferObjects([tx.gas], ID(0xbeef));
  assert.throws(() => assertThawOnly(tx), /not sponsored/);
});

test('refuses splitting the gas coin', () => {
  const tx = new Transaction();
  tx.splitCoins(tx.gas, [1n]);
  assert.throws(() => assertThawOnly(tx), /gas coin/);
});

test('refuses merging the gas coin into a player coin', () => {
  const tx = new Transaction();
  tx.mergeCoins(tx.object(ID(1)), [tx.object(ID(2)), tx.gas]);
  assert.throws(() => assertThawOnly(tx), /gas coin/);
});

test('refuses the gas coin as a call argument', () => {
  const tx = new Transaction();
  tx.moveCall({ target: `${PACKAGE_ID}::glacier::strike`, arguments: [tx.gas] });
  assert.throws(() => assertThawOnly(tx), /gas coin/);
});

test('refuses withdrawing from the sponsor balance', () => {
  const join = new Transaction();
  join.moveCall({ target: `${PACKAGE_ID}::glacier::join`, arguments: [] });
  const data = (from: string) => {
    const d = structuredClone(join.getData());
    d.inputs.push({
      $kind: 'FundsWithdrawal',
      FundsWithdrawal: { reservation: { $kind: 'MaxAmountU64', MaxAmountU64: '1' }, typeArg: { $kind: 'Balance', Balance: '0x2::sui::SUI' }, withdrawFrom: { $kind: from, [from]: true } },
    } as never);
    return { getData: () => d } as Transaction;
  };
  assert.throws(() => assertThawOnly(data('Sponsor')), /only the sender/);
  assert.doesNotThrow(() => assertThawOnly(data('Sender')));
});

test('refuses the same call packed twice into one transaction', () => {
  const tx = new Transaction();
  for (let i = 0; i < 2; i++) tx.moveCall({ target: `${PACKAGE_ID}::tlofi::claim_to_sender`, arguments: [] });
  assert.throws(() => assertThawOnly(tx), /too many/);
});

test('refuses an empty transaction', () => {
  assert.throws(() => assertThawOnly(new Transaction()), /command count/);
});

test('neighbours: corner has 2, edge has 3, middle has 4', () => {
  const blocks = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) blocks.push({ id: ID(y * 3 + x + 1), x, y } as never);
  const state = { width: 3, height: 3, fee: 1n, blocks } as unknown as GlacierState;
  assert.equal(neighbours(state, 0, 0).length, 2);
  assert.equal(neighbours(state, 1, 0).length, 3);
  assert.equal(neighbours(state, 1, 1).length, 4);
});
