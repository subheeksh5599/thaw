'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import agents from '@/lib/agents.json';
import { EXPLORER } from '@/lib/deployment.ts';
import { createGuest, executeSponsored, loadGuest } from '@/lib/guest.ts';
import {
  blastTx,
  type Block,
  type Charge,
  findCharges,
  findMiner,
  fmtTlofi,
  type GameEvent,
  type GlacierState,
  makeClient,
  type Miner,
  neighbours,
  onboardTx,
  readGlacier,
  EventStream,
  shortAddr,
  strikeTx,
  tlofiBalance,
} from '@/lib/thaw.ts';
import { Bolt, Coin, Snowflake, Yeti } from './Art';
import { Board, type Fx } from './Board';

const AGENTS = new Map((agents as { address: string; name: string }[]).map((a) => [a.address, a.name]));

function who(addr: string, me?: string) {
  if (me && addr === me) return 'You';
  return AGENTS.get(addr) ?? shortAddr(addr);
}

function eventKey(e: GameEvent) {
  return `${e.digest}:${e.kind}:${'x' in e ? `${e.x},${e.y}` : ''}`;
}

export default function Game() {
  const client = useMemo(() => makeClient(), []);
  const stream = useMemo(() => new EventStream(client), [client]);
  const [guest, setGuest] = useState<Ed25519Keypair | null>(null);
  const [state, setState] = useState<GlacierState | null>(null);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [miner, setMiner] = useState<Miner | null>(null);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [balance, setBalance] = useState<bigint>(0n);
  const [fx, setFx] = useState<Record<string, Fx>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'bad' | 'gold' } | null>(null);
  const [now, setNow] = useState(Date.now());
  const seen = useRef<Set<string>>(new Set());
  const first = useRef(true);
  const me = guest?.toSuiAddress();

  useEffect(() => setGuest(loadGuest()), []);

  const say = useCallback((text: string, tone: 'ok' | 'bad' | 'gold' = 'ok') => {
    setToast({ text, tone });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 4200);
  }, []);

  const refreshBoard = useCallback(async () => {
    const [s, ev] = await Promise.all([readGlacier(client), stream.poll()]);
    setState(s);
    setEvents([...ev]);
    const fresh: Record<string, Fx> = {};
    for (const e of ev) {
      const k = eventKey(e);
      if (seen.current.has(k)) continue;
      seen.current.add(k);
      if (first.current || !('x' in e)) continue;
      const block = s.blocks.find((b) => b.x === e.x && b.y === e.y);
      if (!block) continue;
      if (e.kind === 'struck') fresh[block.id] = { kind: 'hit', at: Date.now() };
      if (e.kind === 'shattered') fresh[block.id] = { kind: e.outcome, at: Date.now() };
    }
    first.current = false;
    if (Object.keys(fresh).length) setFx((f) => ({ ...f, ...fresh }));
  }, [client, stream]);

  const refreshMe = useCallback(async () => {
    if (!me) return;
    const [m, c, bal] = await Promise.all([findMiner(client, me), findCharges(client, me), tlofiBalance(client, me)]);
    setMiner(m);
    setCharges(c);
    setBalance(bal);
  }, [client, me]);

  useEffect(() => {
    const report = (e: unknown) => {
      (window as unknown as { __thawErr?: string }).__thawErr = String((e as Error)?.stack ?? e);
    };
    refreshBoard().catch(report);
    const t = window.setInterval(() => refreshBoard().catch(report), 2000);
    return () => window.clearInterval(t);
  }, [refreshBoard]);

  useEffect(() => {
    refreshMe().catch(() => {});
    const t = window.setInterval(() => refreshMe().catch(() => {}), 3000);
    return () => window.clearInterval(t);
  }, [refreshMe]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, []);

  const start = useCallback(async () => {
    setBusy('Making your miner…');
    try {
      const kp = guest ?? createGuest();
      setGuest(kp);
      const m = await findMiner(client, kp.toSuiAddress());
      await executeSponsored(client, kp, onboardTx(!m));
      say('You have a pickaxe and 100k tLOFI. Pick a block.', 'ok');
      setTimeout(() => refreshMe().catch(() => {}), 600);
    } catch (e) {
      say((e as Error).message, 'bad');
    } finally {
      setBusy(null);
    }
  }, [client, guest, refreshMe, say]);

  const strike = useCallback(
    async (b: Block) => {
      if (!guest || !miner || !state) return say('Start mining first.', 'bad');
      if (miner.frozenUntilMs > Date.now()) return say('You are frozen. Wait for the thaw.', 'bad');
      if (balance < state.fee) return say('Out of tLOFI. Claim more.', 'bad');
      setPending((p) => new Set(p).add(b.id));
      try {
        const { digest } = await executeSponsored(client, guest, strikeTx(b.id, miner.id, state.fee));
        const tx = await client.core.waitForTransaction({ digest, include: { events: true } });
        const evs = (tx.$kind === 'Transaction' ? tx.Transaction.events : []) ?? [];
        const sh = evs.find((e) => e.eventType.endsWith('::Shattered'));
        if (sh) {
          const j = sh.json as Record<string, string>;
          const out = Number(j.outcome);
          const pay = BigInt(j.payout ?? 0);
          if (out === 0) say(`JACKPOT. ${fmtTlofi(pay)} tLOFI is yours.`, 'gold');
          else if (out === 1) say('Refreeze! The block healed and you are frozen for 20s.', 'bad');
          else say(`Fault line. ${fmtTlofi(pay)} tLOFI and a charge. Click the bolt to blast.`, 'gold');
        }
      } catch (e) {
        say((e as Error).message, 'bad');
      } finally {
        setPending((p) => {
          const n = new Set(p);
          n.delete(b.id);
          return n;
        });
        refreshBoard().catch(() => {});
        refreshMe().catch(() => {});
      }
    },
    [balance, client, guest, miner, refreshBoard, refreshMe, say, state],
  );

  const blast = useCallback(
    async (c: Charge) => {
      if (!guest || !miner || !state) return;
      const targets = neighbours(state, c.x, c.y);
      setBusy('Blasting…');
      try {
        const { digest } = await executeSponsored(client, guest, blastTx(c, targets, miner.id));
        const tx = await client.core.waitForTransaction({ digest, include: { events: true } });
        const evs = (tx.$kind === 'Transaction' ? tx.Transaction.events : []) ?? [];
        const broke = evs.filter((e) => e.eventType.endsWith('::Shattered'));
        const won = broke.reduce((s, e) => s + BigInt((e.json as Record<string, string>).payout ?? 0), 0n);
        say(broke.length ? `Avalanche! ${broke.length} blocks shattered, ${fmtTlofi(won)} tLOFI.` : 'Blast cracked the neighbours.', 'gold');
      } catch (e) {
        say((e as Error).message, 'bad');
      } finally {
        setBusy(null);
        refreshBoard().catch(() => {});
        refreshMe().catch(() => {});
      }
    },
    [client, guest, miner, refreshBoard, refreshMe, say, state],
  );

  const claim = useCallback(async () => {
    if (!guest) return;
    setBusy('Claiming tLOFI…');
    try {
      await executeSponsored(client, guest, onboardTx(false));
      say('+100k tLOFI', 'ok');
    } catch (e) {
      say((e as Error).message, 'bad');
    } finally {
      setBusy(null);
      refreshMe().catch(() => {});
    }
  }, [client, guest, refreshMe, say]);

  const stats = useMemo(() => {
    if (!state) return null;
    const alive = state.blocks.filter((b) => !b.broken);
    const frozen = alive.reduce((s, b) => s + b.pot, 0n);
    const maxPot = alive.reduce((m, b) => (b.pot > m ? b.pot : m), 0n);
    return { alive: alive.length, total: state.blocks.length, frozen, maxPot };
  }, [state]);

  const winners = useMemo(() => {
    const m = new Map<string, bigint>();
    for (const e of events) if (e.kind === 'shattered') m.set(e.by, (m.get(e.by) ?? 0n) + e.payout);
    return [...m.entries()].sort((a, b) => (b[1] > a[1] ? 1 : -1)).slice(0, 5);
  }, [events]);

  const frozenLeft = miner ? Math.max(0, miner.frozenUntilMs - now) : 0;

  return (
    <main className="wrap">
      <header className="top">
        <div className="brand">
          <Yeti size={64} swing={pending.size > 0} />
          <div>
            <h1>THAW</h1>
            <p className="tag">One glacier. Every block is a Sui object. Humans and AI agents mine it at the same time.</p>
          </div>
        </div>
        <div className="me">
          {!miner ? (
            <button className="primary" onClick={start} disabled={!!busy}>
              {busy ?? 'Start mining (no wallet, no gas)'}
            </button>
          ) : (
            <div className="hud">
              <span title="Your tLOFI">
                <Coin /> {fmtTlofi(balance)}
              </span>
              <span title="Jackpots">🏆 {miner.jackpots}</span>
              <span title="Total won">won {fmtTlofi(miner.won)}</span>
              {charges.length > 0 && (
                <span className="hot" title="Charges: click a bolt on the glacier">
                  <Bolt /> {charges.length}
                </span>
              )}
              {balance < (state?.fee ?? 0n) && (
                <button onClick={claim} disabled={!!busy}>
                  Claim tLOFI
                </button>
              )}
              {me && (
                <a className="addr" href={`${EXPLORER}/account/${me}`} target="_blank" rel="noreferrer">
                  {shortAddr(me)}
                </a>
              )}
            </div>
          )}
        </div>
      </header>

      {stats && (
        <section className="strip">
          <span>
            <b>{stats.alive}</b>/{stats.total} blocks standing
          </span>
          <span>
            <Coin /> <b>{fmtTlofi(stats.frozen)}</b> tLOFI frozen in the ice
          </span>
          <span>strike costs {fmtTlofi(state?.fee ?? 0n)} tLOFI, paid into the block</span>
        </section>
      )}

      <section className="stage">
        <div className="board-wrap">
          {state ? (
            <Board
              state={state}
              fx={fx}
              charges={charges}
              pending={pending}
              maxPot={stats?.maxPot ?? 0n}
              onStrike={strike}
              onBlast={blast}
              disabled={!miner || frozenLeft > 0}
            />
          ) : (
            <div className="loading">Reading the glacier from Sui…</div>
          )}
          {frozenLeft > 0 && (
            <div className="frozen">
              <Snowflake size={42} />
              <b>Frozen</b>
              <span>{Math.ceil(frozenLeft / 1000)}s</span>
            </div>
          )}
        </div>

        <aside className="side">
          <div className="card">
            <h2>What is inside a block?</h2>
            <p>Nobody knows until it breaks. Sui's on-chain randomness decides at the moment of the last hit:</p>
            <ul className="odds">
              <li>
                <Coin /> <b>Jackpot 55%</b> you take the whole pot
              </li>
              <li>
                <Snowflake /> <b>Refreeze 20%</b> the block heals, you freeze 20s
              </li>
              <li>
                <Bolt /> <b>Fault line 25%</b> pot plus a charge that blasts its neighbours
              </li>
            </ul>
          </div>
          <div className="card">
            <h2>Top miners (recent)</h2>
            {winners.length === 0 && <p className="muted">No breaks yet.</p>}
            <ol className="lb">
              {winners.map(([a, v]) => (
                <li key={a} className={AGENTS.has(a) ? 'agent' : ''}>
                  <span>
                    {AGENTS.has(a) ? '🤖 ' : ''}
                    {who(a, me)}
                  </span>
                  <span>{fmtTlofi(v)}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="card feed">
            <h2>Live from the chain</h2>
            <ul>
              {events.slice(0, 18).map((e) => (
                <li key={eventKey(e)} className={e.kind}>
                  <a href={`${EXPLORER}/tx/${e.digest}`} target="_blank" rel="noreferrer">
                    {line(e, me)}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </section>

      {toast && <div className={`toast ${toast.tone}`}>{toast.text}</div>}
    </main>
  );
}

function line(e: GameEvent, me?: string) {
  const name = (a: string) => `${AGENTS.has(a) ? '🤖 ' : ''}${who(a, me)}`;
  switch (e.kind) {
    case 'struck':
      return `${name(e.by)} hit (${e.x},${e.y}) · ${e.hpLeft} HP left`;
    case 'shattered':
      if (e.outcome === 'jackpot') return `${name(e.by)} broke (${e.x},${e.y}) · JACKPOT ${fmtTlofi(e.payout)}`;
      if (e.outcome === 'refreeze') return `${name(e.by)} hit a refreeze at (${e.x},${e.y})`;
      return `${name(e.by)} found a fault line at (${e.x},${e.y}) · ${fmtTlofi(e.payout)}`;
    case 'blasted':
      return `${name(e.by)} blasted around (${e.x},${e.y})`;
    case 'seeded':
      return `${fmtTlofi(e.amount)} tLOFI frozen into a block`;
  }
}
