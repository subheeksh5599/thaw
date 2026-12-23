// Chain logic shared by the web app and the AI agents (plain TS, no React, runs in Node too).
import { GrpcWebFetchTransport } from '@protobuf-ts/grpcweb-transport';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction, coinWithBalance } from '@mysten/sui/transactions';
import {
  CHARGE_TYPE,
  COIN_PACKAGE_ID,
  COIN_TYPE,
  DECIMALS,
  FAUCET_ID,
  GLACIER_ID,
  GRPC_URLS,
  MINER_TYPE,
  NETWORK,
  PACKAGE_ID,
  REGISTRY_ID,
} from './deployment.ts';
import { failoverFetch } from './rpc.ts';

export type Block = {
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  pot: bigint;
  broken: boolean;
  strikes: number;
  refreezes: number;
  version: string;
};

export type GlacierState = { width: number; height: number; fee: bigint; paused: boolean; blocks: Block[] };

export type Miner = {
  id: string;
  frozenUntilMs: number;
  strikes: number;
  breaks: number;
  jackpots: number;
  won: bigint;
};

export type Charge = { id: string; x: number; y: number };

export const OUTCOME = ['jackpot', 'refreeze', 'fault'] as const;
export type Outcome = (typeof OUTCOME)[number];

export type GameEvent =
  | { kind: 'struck'; digest: string; checkpoint?: string; x: number; y: number; by: string; hpLeft: number; pot: bigint; damage: number }
  | { kind: 'shattered'; digest: string; checkpoint?: string; x: number; y: number; by: string; outcome: Outcome; payout: bigint }
  | { kind: 'blasted'; digest: string; checkpoint?: string; x: number; y: number; by: string; targets: number }
  | { kind: 'regrown'; digest: string; checkpoint?: string; x: number; y: number; by: string; pot: bigint }
  | { kind: 'seeded'; digest: string; checkpoint?: string; block: string; amount: bigint };

export function makeClient() {
  return new SuiGrpcClient({
    network: NETWORK,
    transport: new GrpcWebFetchTransport({ baseUrl: GRPC_URLS[0], fetch: failoverFetch(GRPC_URLS) }),
  });
}

export type Client = ReturnType<typeof makeClient>;

const n = (v: unknown) => Number(v ?? 0);
const b = (v: unknown) => BigInt((v as string | number | undefined) ?? 0);

export function toTlofi(raw: bigint): number {
  return Number(raw) / 10 ** DECIMALS;
}

export function fmtTlofi(raw: bigint): string {
  const v = toTlofi(raw);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 10_000) return `${Math.round(v / 1000)}k`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return `${Math.round(v)}`;
}

let cachedIds: string[] | null = null;

export async function readGlacier(client: Client): Promise<GlacierState> {
  // The glacier itself is read every time: the admin can pause it or change the fee.
  const meta = client.core.getObject({ objectId: GLACIER_ID, include: { json: true } }).then((g) => g.object.json as Record<string, unknown>);
  cachedIds ??= (await meta).blocks as string[];
  const ids = cachedIds;
  const pages: Promise<Block[]>[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const slice = ids.slice(i, i + 50);
    pages.push(
      client.core.getObjects({ objectIds: slice, include: { json: true } }).then((r) =>
        r.objects.flatMap((o) => {
          if (o instanceof Error || !('json' in o) || !o.json) return [];
          const j = o.json as Record<string, unknown>;
          return [
            {
              id: o.objectId,
              x: n(j.x),
              y: n(j.y),
              hp: n(j.hp),
              maxHp: n(j.max_hp),
              pot: b(j.pot),
              broken: Boolean(j.broken),
              strikes: n(j.strikes),
              refreezes: n(j.refreezes),
              version: o.version,
            },
          ];
        }),
      ),
    );
  }
  const [j, ...rows] = await Promise.all([meta, ...pages]);
  return { width: n(j.width), height: n(j.height), fee: b((j.params as Record<string, unknown>).strike_fee), paused: Boolean(j.paused), blocks: rows.flat() };
}

export async function findMiner(client: Client, owner: string): Promise<Miner | null> {
  const r = await client.core.listOwnedObjects({ owner, type: MINER_TYPE, include: { json: true }, limit: 10 });
  const mine = r.objects.find((o) => (o.json as Record<string, unknown> | undefined)?.glacier === GLACIER_ID);
  if (!mine) return null;
  const j = mine.json as Record<string, unknown>;
  return {
    id: mine.objectId,
    frozenUntilMs: n(j.frozen_until_ms),
    strikes: n(j.strikes),
    breaks: n(j.breaks),
    jackpots: n(j.jackpots),
    won: b(j.won),
  };
}

export async function findCharges(client: Client, owner: string): Promise<Charge[]> {
  const r = await client.core.listOwnedObjects({ owner, type: CHARGE_TYPE, include: { json: true }, limit: 50 });
  return r.objects
    .filter((o) => (o.json as Record<string, unknown> | undefined)?.glacier === GLACIER_ID)
    .map((o) => {
      const j = o.json as Record<string, unknown>;
      return { id: o.objectId, x: n(j.x), y: n(j.y) };
    });
}

export async function tlofiBalance(client: Client, owner: string): Promise<bigint> {
  const r = await client.core.getBalance({ owner, coinType: COIN_TYPE });
  return BigInt(r.balance.balance);
}

export async function suiBalance(client: Client, owner: string): Promise<bigint> {
  const r = await client.core.getBalance({ owner });
  return BigInt(r.balance.balance);
}

// === Transaction builders (return a Transaction with no sender/gas set) ===

/** The glacier's coin type, passed to every call. */
const T = [COIN_TYPE];

/** Claim tLOFI from the faucet and/or create a Miner. */
export function onboardTx(withMiner: boolean, withClaim = true) {
  const tx = new Transaction();
  if (withClaim) tx.moveCall({ target: `${COIN_PACKAGE_ID}::tlofi::claim_to_sender`, arguments: [tx.object(FAUCET_ID)] });
  if (withMiner) tx.moveCall({ target: `${PACKAGE_ID}::glacier::join`, typeArguments: T, arguments: [tx.object(GLACIER_ID), tx.object(REGISTRY_ID)] });
  return tx;
}

export function strikeTx(blockId: string, minerId: string, fee: bigint) {
  const tx = new Transaction();
  const pay = coinWithBalance({ type: COIN_TYPE, balance: fee });
  tx.moveCall({
    target: `${PACKAGE_ID}::glacier::strike`,
    typeArguments: T,
    arguments: [tx.object(GLACIER_ID), tx.object(blockId), tx.object(minerId), pay, tx.object.random(), tx.object.clock()],
  });
  return tx;
}

/** Pack a hole with snow: the block returns at full HP with the fee as its first pot. */
export function regrowTx(blockId: string, fee: bigint) {
  const tx = new Transaction();
  const pay = coinWithBalance({ type: COIN_TYPE, balance: fee });
  tx.moveCall({ target: `${PACKAGE_ID}::glacier::regrow`, typeArguments: T, arguments: [tx.object(GLACIER_ID), tx.object(blockId), pay, tx.object.clock()] });
  return tx;
}

export function neighbours(state: GlacierState, x: number, y: number): Block[] {
  const at = (cx: number, cy: number) => state.blocks.find((bl) => bl.x === cx && bl.y === cy);
  return [at(x, y - 1), at(x + 1, y), at(x, y + 1), at(x - 1, y)].filter((bl): bl is Block => Boolean(bl));
}

/** Blast every neighbour of the charge. Broken neighbours are skipped on-chain. */
export function blastTx(charge: Charge, targets: Block[], minerId: string) {
  if (targets.length < 2 || targets.length > 4) throw new Error(`a blast needs 2-4 neighbours, got ${targets.length}`);
  const tx = new Transaction();
  tx.moveCall({
    target: `${PACKAGE_ID}::glacier::blast${targets.length}`,
    typeArguments: T,
    arguments: [
      tx.object(GLACIER_ID),
      tx.object(charge.id),
      ...targets.map((t) => tx.object(t.id)),
      tx.object(minerId),
      tx.object.random(),
      tx.object.clock(),
    ],
  });
  return tx;
}

/** How many charges fit in one move; the sponsor allows this many. */
export const MOVE_CHARGES = 5;

/** Move a guest's miner, coins and charges to another address. Signed by the guest. */
export function moveTx(to: string, what: { minerId?: string; coins: bigint; charges: Charge[] }) {
  const tx = new Transaction();
  const g = () => tx.object(GLACIER_ID);
  if (what.minerId) {
    tx.moveCall({ target: `${PACKAGE_ID}::glacier::move_miner`, typeArguments: T, arguments: [g(), tx.object(REGISTRY_ID), tx.object(what.minerId), tx.pure.address(to), tx.object.clock()] });
  }
  if (what.coins > 0n) {
    tx.moveCall({ target: `${PACKAGE_ID}::glacier::move_coins`, typeArguments: T, arguments: [g(), coinWithBalance({ type: COIN_TYPE, balance: what.coins }), tx.pure.address(to)] });
  }
  for (const c of what.charges.slice(0, MOVE_CHARGES)) {
    tx.moveCall({ target: `${PACKAGE_ID}::glacier::move_charge`, typeArguments: T, arguments: [g(), tx.object(c.id), tx.pure.address(to)] });
  }
  return tx;
}

/** A bare glacier to draw while the chain is loading: right shape, no numbers. */
export function blankGlacier(width = 16, height = 10): GlacierState {
  const blocks = Array.from({ length: width * height }, (_, i) => ({
    id: `blank-${i}`, x: i % width, y: Math.floor(i / width), hp: 1, maxHp: 1, pot: 0n, broken: false, strikes: 0, refreezes: 0, version: '0',
  }));
  return { width, height, fee: 0n, paused: false, blocks };
}

// === Events ===

/** Unique per event: one transaction can break several blocks or seed many. */
export function eventKey(e: GameEvent) {
  return `${e.digest}:${e.kind}:${e.kind === 'seeded' ? e.block : `${e.x},${e.y}`}`;
}

export function parseEvent(e: { eventType: string; json?: unknown; transactionDigest: string; checkpoint?: unknown }): GameEvent | null {
  const j = (e.json ?? {}) as Record<string, unknown>;
  const name = e.eventType.split('::').pop();
  const base = { digest: e.transactionDigest, checkpoint: e.checkpoint ? String(e.checkpoint) : undefined };
  switch (name) {
    case 'Struck':
      return { kind: 'struck', ...base, x: n(j.x), y: n(j.y), by: String(j.by), hpLeft: n(j.hp_left), pot: b(j.pot), damage: n(j.damage) };
    case 'Shattered':
      return { kind: 'shattered', ...base, x: n(j.x), y: n(j.y), by: String(j.by), outcome: OUTCOME[n(j.outcome)] ?? 'jackpot', payout: b(j.payout) };
    case 'Blasted':
      return { kind: 'blasted', ...base, x: n(j.x), y: n(j.y), by: String(j.by), targets: n(j.targets) };
    case 'Regrown':
      return { kind: 'regrown', ...base, x: n(j.x), y: n(j.y), by: String(j.by), pot: b(j.pot) };
    case 'Seeded':
      return { kind: 'seeded', ...base, block: String(j.block), amount: b(j.amount) };
    default:
      return null;
  }
}

export async function recentEvents(client: Client, limit = 40): Promise<GameEvent[]> {
  const r = await client.core.listEvents({ filter: { emitModule: `${PACKAGE_ID}::glacier` }, limit, order: 'descending' });
  return r.events.map(parseEvent).filter((e): e is GameEvent => e !== null);
}

export type Claim = { digest: string; at: number; by: string; amount: bigint };

/** Latest faucet claims, read from the transactions themselves. */
export async function recentClaims(client: Client, max = 12): Promise<Claim[]> {
  for (const limit of [20, 8, 3, 1]) {
    try {
      const r = await client.core.listTransactions({
        filter: { function: `${COIN_PACKAGE_ID}::tlofi::claim_to_sender` },
        limit,
        order: 'descending',
        include: { transaction: true, balanceChanges: true },
      });
      return r.transactions
        .flatMap((t) => {
          if (t.$kind !== 'Transaction') return [];
          const by = t.Transaction.transaction.sender;
          const got = t.Transaction.balanceChanges.find((c) => c.address === by && c.coinType === COIN_TYPE);
          if (!by || !got || BigInt(got.amount) <= 0n) return [];
          return [{ digest: t.Transaction.digest, at: Number(t.Transaction.timestampMs ?? 0), by, amount: BigInt(got.amount) }];
        })
        .slice(0, max);
    } catch {
      // the scan reached pruned history: ask for fewer
    }
  }
  return [];
}

/**
 * Live event feed over gRPC. A fullnode only keeps recent checkpoints, and a descending scan that
 * runs out of matches walks into pruned history and errors, so the first page shrinks until it fits.
 * After that, only events newer than the cursor are fetched.
 */
export class EventStream {
  events: GameEvent[] = [];
  private cursor: string | null = null;
  private client: Client;
  private keep: number;
  constructor(client: Client, keep = 60) {
    this.client = client;
    this.keep = keep;
  }

  async poll(): Promise<GameEvent[]> {
    const filter = { emitModule: `${PACKAGE_ID}::glacier` };
    if (this.cursor === null) {
      for (const limit of [50, 20, 8, 3, 1]) {
        try {
          const r = await this.client.core.listEvents({ filter, limit, order: 'descending' });
          this.events = r.events.map(parseEvent).filter((e): e is GameEvent => e !== null);
          this.cursor = r.startCursor ?? null;
          return this.events;
        } catch {
          // try a smaller first page
        }
      }
      return this.events;
    }
    const r = await this.client.core.listEvents({ filter, limit: 50, after: this.cursor });
    if (r.events.length) {
      const fresh = r.events.map(parseEvent).filter((e): e is GameEvent => e !== null).reverse();
      const have = new Set(this.events.map(eventKey));
      this.events = [...fresh.filter((e) => !have.has(eventKey(e))), ...this.events].slice(0, this.keep);
      this.cursor = r.endCursor ?? this.cursor;
    }
    return this.events;
  }
}

export function shortAddr(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}
