import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GLACIER_ID } from '../lib/deployment.ts';
import { Limiter } from '../lib/limit.ts';
import { BANK_FLOOR, FAUCET_MS, moveDelay, SPONSOR_STEP, SPONSOR_TARGET, SUI, topUp, UPKEEP_MS, wantsFaucet } from '../lib/pace.ts';
import { rankMiners } from '../lib/query.ts';

test('a drained website wallet gets one small step per round, never the whole bank', () => {
  assert.equal(topUp(0n, 100n * SUI), SPONSOR_STEP);
  assert.equal(topUp(SPONSOR_TARGET - 1n, 100n * SUI), 1n);
  assert.equal(topUp(SPONSOR_TARGET, 100n * SUI), 0n);
  assert.equal(topUp(0n, SPONSOR_STEP), 0n);
});

test('a non-stop drain costs less per day than the faucet can bring in', () => {
  const rounds = BigInt((24 * 60 * 60_000) / UPKEEP_MS);
  const claims = BigInt((24 * 60 * 60_000) / FAUCET_MS);
  assert.ok(SPONSOR_STEP * rounds < SUI * claims);
});

test('AI miners speed up for company, slow down alone, and stop when gas is short', () => {
  const now = 1_000_000_000;
  const busy = moveDelay(3n * SUI, now - 1000, now)!;
  const idle = moveDelay(3n * SUI, 0, now)!;
  assert.ok(busy < idle);
  assert.equal(moveDelay(BANK_FLOOR, now - 1000, now), idle);
  assert.equal(moveDelay(BANK_FLOOR - 1n, now - 1000, now), null);
});

test('the faucet is asked only when low, and not too often', () => {
  assert.equal(wantsFaucet(SUI, 0, FAUCET_MS), true);
  assert.equal(wantsFaucet(SUI, 1, FAUCET_MS), false);
  assert.equal(wantsFaucet(10n * SUI, 0, FAUCET_MS), false);
});

test('limiter blocks past the limit and lets go after the window', () => {
  const l = new Limiter(2, 1000);
  assert.deepEqual([l.take('a', 0), l.take('a', 1), l.take('a', 2), l.take('b', 2)], [true, true, false, true]);
  assert.equal(l.take('a', 1001), true);
});

test('leaderboard adds up miners per owner, skips other glaciers and miners who never struck', () => {
  const m = (owner: string, won: string, strikes: string, glacier = GLACIER_ID) => ({
    owner: { address: { address: owner } },
    asMoveObject: { contents: { json: { glacier, won, strikes, breaks: '1', jackpots: '0' } } },
  });
  const r = rankMiners([m('0xa', '5', '1'), m('0xb', '7', '1'), m('0xa', '4', '2'), m('0xc', '0', '0'), m('0xd', '99', '9', '0x1')]);
  assert.deepEqual(r.map((x) => [x.owner, x.won, x.strikes]), [['0xa', 9n, 3], ['0xb', 7n, 1]]);
});
