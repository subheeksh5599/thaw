// The keeper's spending rules. Pure functions, so they can be tested without a chain.
export const SUI = 1_000_000_000n;

/** Website gas wallet: filled to TARGET, at most STEP per upkeep round. STEP is what an attacker can burn per round. */
export const SPONSOR_TARGET = SUI / 2n;
export const SPONSOR_STEP = SUI / 20n;
export const UPKEEP_MS = 10 * 60_000;

/** Below this the AI miners stop, so what is left goes to players. */
export const BANK_FLOOR = SUI / 2n;
/** Below this the bank asks the public testnet faucet for 1 SUI, at most once per FAUCET_MS. */
export const BANK_LOW = 4n * SUI;
export const FAUCET_MS = 3 * 60 * 60_000;

export const POT_TARGET = 1_200_000n * 1_000_000_000n;
export const HOLE_SHARE = 0.3;

const BUSY_MS = 4_000;
const IDLE_MS = 20_000;
const HUMAN_MS = 3 * 60_000;

export function topUp(sponsor: bigint, bank: bigint): bigint {
  if (sponsor >= SPONSOR_TARGET || bank <= SPONSOR_STEP * 2n) return 0n;
  const missing = SPONSOR_TARGET - sponsor;
  return missing < SPONSOR_STEP ? missing : SPONSOR_STEP;
}

/** Time between AI moves: quick while someone else is playing, slow when nobody is, stopped when gas is short. */
export function moveDelay(bank: bigint, lastHumanMs: number, now: number): number | null {
  if (bank < BANK_FLOOR) return null;
  return now - lastHumanMs < HUMAN_MS && bank > 2n * BANK_FLOOR ? BUSY_MS : IDLE_MS;
}

/** A standby takes over when the crew has been silent this long, works for LEASE_MS, then goes quiet and looks again. */
export const SILENT_MS = 5 * 60_000;
export const LEASE_MS = 10 * 60_000;

export function standbyMayAct(leaseUntil: number, lastCrewMove: number, now: number) {
  return now < leaseUntil || now - lastCrewMove >= SILENT_MS;
}

export function wantsFaucet(bank: bigint, lastAskMs: number, now: number) {
  return bank < BANK_LOW && now - lastAskMs >= FAUCET_MS;
}
