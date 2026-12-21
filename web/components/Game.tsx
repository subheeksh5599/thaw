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
  EventStream,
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
  shortAddr,
  strikeTx,
  tlofiBalance,
} from '@/lib/thaw.ts';
import { Avatar, Glyph, YetiMark } from './Art';
import { Board, type Fx } from './Board';

const AGENTS = new Map((agents as { address: string; name: string }[]).map((a) => [a.address, a.name]));
type Tone = 'ok' | 'bad' | 'gold' | 'ember';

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
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: Tone } | null>(null);
  const [showHow, setShowHow] = useState(false);
  const [now, setNow] = useState(Date.now());
  const seen = useRef<Set<string>>(new Set());
  const first = useRef(true);
  const me = guest?.toSuiAddress();

  useEffect(() => setGuest(loadGuest()), []);

  const say = useCallback((text: string, tone: Tone = 'ok') => {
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
    refreshBoard().catch(() => {});
    const t = window.setInterval(() => refreshBoard().catch(() => {}), 2000);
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

  const block = useMemo(() => state?.blocks.find((b) => b.id === selected) ?? null, [state, selected]);

  // Default selection: the richest block, preferring one that is a single hit from breaking.
  useEffect(() => {
    if (!state || (block && !block.broken)) return;
    const alive = state.blocks.filter((b) => !b.broken);
    const best = [...alive].sort((a, b) => Number(b.pot - a.pot) || a.hp - b.hp)[0];
    if (best) setSelected(best.id);
  }, [state, block]);

  const start = useCallback(async () => {
    setBusy('Making your miner…');
    try {
      const kp = guest ?? createGuest();
      setGuest(kp);
      const m = await findMiner(client, kp.toSuiAddress());
      await executeSponsored(client, kp, onboardTx(!m));
      say('Pickaxe ready. 100,000 tLOFI in your pocket.', 'ok');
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
      if (miner.frozenUntilMs > Date.now()) return say('Frozen. Wait for the thaw.', 'bad');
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
          if (out === 0) say(`Jackpot · +${fmtTlofi(pay)} tLOFI`, 'gold');
          else if (out === 1) say('Refreeze · the block healed, you are frozen 20s', 'bad');
          else say(`Fault line · +${fmtTlofi(pay)} tLOFI and a charge`, 'ember');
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
      setBusy('Blasting…');
      try {
        const { digest } = await executeSponsored(client, guest, blastTx(c, neighbours(state, c.x, c.y), miner.id));
        const tx = await client.core.waitForTransaction({ digest, include: { events: true } });
        const evs = (tx.$kind === 'Transaction' ? tx.Transaction.events : []) ?? [];
        const broke = evs.filter((e) => e.eventType.endsWith('::Shattered'));
        const won = broke.reduce((s, e) => s + BigInt((e.json as Record<string, string>).payout ?? 0), 0n);
        say(broke.length ? `Avalanche · ${broke.length} blocks, +${fmtTlofi(won)} tLOFI` : 'Blast cracked the neighbours', 'ember');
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
    setBusy('Claiming…');
    try {
      await executeSponsored(client, guest, onboardTx(false));
      say('+100,000 tLOFI', 'ok');
    } catch (e) {
      say((e as Error).message, 'bad');
    } finally {
      setBusy(null);
      refreshMe().catch(() => {});
    }
  }, [client, guest, refreshMe, say]);

  // Space or Enter strikes the selected block.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'Enter') && block && !block.broken && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        strike(block);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [block, strike]);

  const stats = useMemo(() => {
    if (!state) return null;
    const alive = state.blocks.filter((b) => !b.broken);
    const frozen = alive.reduce((s, b) => s + b.pot, 0n);
    const biggest = alive.reduce((m, b) => (b.pot > m ? b.pot : m), 0n);
    return { alive: alive.length, total: state.blocks.length, frozen, biggest };
  }, [state]);

  const miners = useMemo(() => {
    const m = new Map<string, { won: bigint; breaks: number }>();
    for (const e of events)
      if (e.kind === 'shattered' && e.outcome !== 'refreeze') {
        const r = m.get(e.by) ?? { won: 0n, breaks: 0 };
        m.set(e.by, { won: r.won + e.payout, breaks: r.breaks + 1 });
      }
    return [...m.entries()].sort((a, b) => (b[1].won > a[1].won ? 1 : -1)).slice(0, 6);
  }, [events]);

  const frozenLeft = miner ? Math.max(0, miner.frozenUntilMs - now) : 0;
  const strikeLabel = !miner
    ? 'Start mining first'
    : frozenLeft > 0
      ? `Frozen · ${Math.ceil(frozenLeft / 1000)}s`
      : !block
        ? 'Pick a block'
        : pending.has(block.id)
          ? 'Striking…'
          : `Strike · ${fmtTlofi(state?.fee ?? 0n)} tLOFI`;

  return (
    <div className="app">
      <header className="nav">
        <div className="nav-l">
          <a className="mark" href="/">
            <YetiMark />
            <span>THAW</span>
          </a>
          <nav>
            <a className="on">Mine</a>
            <a onClick={() => setShowHow(true)}>How it works</a>
          </nav>
        </div>
        <div className="nav-r">
          <span className="chip">
            <i className="dot" /> Sui testnet
          </span>
          {miner && (
            <span className="chip">
              <Glyph size={13} /> {fmtTlofi(balance)}
            </span>
          )}
          {miner && balance < (state?.fee ?? 0n) && (
            <button className="chip-btn" onClick={claim} disabled={!!busy}>
              Claim tLOFI
            </button>
          )}
          {miner && me ? (
            <a className="pill ghost" href={`${EXPLORER}/account/${me}`} target="_blank" rel="noreferrer">
              <Avatar seed={me} size={18} /> {shortAddr(me)}
            </a>
          ) : (
            <button className="pill" onClick={start} disabled={!!busy}>
              {busy ?? 'Start mining'}
            </button>
          )}
        </div>
      </header>

      <main className="main">
        <section className="left">
          {state ? (
            <Board state={state} fx={fx} charges={charges} pending={pending} selected={selected} onSelect={(b) => setSelected(b.id)} onBlast={blast} />
          ) : (
            <div className="grid-skel">Reading the glacier from Sui…</div>
          )}
          <p className="legend-m">Brighter blocks hold more tLOFI. Gold edge: one hit from breaking.</p>
          <p className="legend">
            <span>
              <i className="lg-hp" /> HP left
            </span>
            <span>
              <Glyph /> tLOFI frozen inside
            </span>
            <span>✻ refrozen before</span>
            <span>⚡ your charge, click to blast</span>
          </p>
        </section>

        <aside className="right">
          <div className="stats">
            <div>
              <b>
                <Glyph size={18} />
                {stats ? fmtTlofi(stats.frozen) : '·'}
              </b>
              <span>Frozen</span>
            </div>
            <div>
              <b className="gold">{stats ? fmtTlofi(stats.biggest) : '·'}</b>
              <span>Biggest pocket</span>
            </div>
            <div>
              <b>{stats ? stats.alive : '·'}</b>
              <span>Standing</span>
            </div>
          </div>

          <div className="panel">
            <div className="row head">
              <span className="label">Selected</span>
              <span className="muted">{block ? `(${block.x}, ${block.y})` : ''}</span>
            </div>
            <div className="hero">
              <div className="big">
                <Glyph size={26} />
                {block ? fmtTlofi(block.pot) : '0'}
              </div>
              <div className="sub">
                {block ? (
                  <>
                    {block.hp} of {block.maxHp} HP · {block.hp === 1 ? 'next hit breaks it' : `${block.hp} hits to break`}
                    {block.refreezes > 0 ? ` · refrozen ${block.refreezes}×` : ''}
                  </>
                ) : (
                  'Pick a block on the glacier'
                )}
              </div>
            </div>
            <div className="odds">
              <div>
                <b className="gold">55%</b>
                <span>Jackpot</span>
              </div>
              <div>
                <b className="ice">20%</b>
                <span>Refreeze</span>
              </div>
              <div>
                <b className="ember">25%</b>
                <span>Fault line</span>
              </div>
            </div>
            {miner ? (
              <button className="cta" disabled={!block || frozenLeft > 0 || (block && pending.has(block.id))} onClick={() => block && strike(block)}>
                {strikeLabel}
              </button>
            ) : (
              <button className="cta" onClick={start} disabled={!!busy}>
                {busy ?? 'Start mining · no wallet, no gas'}
              </button>
            )}
            {charges.length > 0 && (
              <p className="charge-note">
                ⚡ {charges.length} charge{charges.length > 1 ? 's' : ''} ready. Click the bolt on the glacier to blast every block around it.
              </p>
            )}
            {miner && (
              <div className="mine">
                <div>
                  <span className="label">Strikes</span>
                  <b>{miner.strikes}</b>
                </div>
                <div>
                  <span className="label">Breaks</span>
                  <b>{miner.breaks}</b>
                </div>
                <div>
                  <span className="label">Jackpots</span>
                  <b>{miner.jackpots}</b>
                </div>
                <div>
                  <span className="label">Won</span>
                  <b>{fmtTlofi(miner.won)}</b>
                </div>
              </div>
            )}
          </div>

          <div className="panel">
            <div className="row head">
              <span className="label">Miners</span>
              <span className="muted">recent breaks</span>
            </div>
            {miners.length === 0 && <p className="muted small">No breaks yet.</p>}
            <ul className="miners">
              {miners.map(([a, r]) => (
                <li key={a}>
                  <Avatar seed={a} />
                  <span className="name">
                    {who(a, me)}
                    {AGENTS.has(a) && <em>AI</em>}
                  </span>
                  <span className="muted">{r.breaks}×</span>
                  <span className="won">
                    <Glyph />
                    {fmtTlofi(r.won)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="panel">
            <div className="row head">
              <span className="label">Live</span>
              <span className="muted">
                <i className="dot" /> from the chain
              </span>
            </div>
            <ul className="feed">
              {events.slice(0, 14).map((e) => (
                <li key={eventKey(e)} className={e.kind === 'shattered' ? e.outcome : e.kind}>
                  <a href={`${EXPLORER}/tx/${e.digest}`} target="_blank" rel="noreferrer">
                    {line(e, me)}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </main>

      {showHow && (
        <div className="modal" onClick={() => setShowHow(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h2>How THAW works</h2>
            <ol>
              <li>The glacier is 160 blocks. Each block is its own object on Sui, so strikes on different blocks never wait for each other.</li>
              <li>A strike costs 100 tLOFI. The fee goes into the block you hit, so busy blocks get richer.</li>
              <li>Whoever lands the last hit gets what is inside. Sui's on-chain randomness picks it in that same transaction: 55% jackpot (the whole pot), 20% refreeze (the block heals, you freeze 20s), 25% fault line (the pot plus a charge).</li>
              <li>A charge blasts every block around the fault line for 2 damage at once. Anything it breaks pays out too.</li>
              <li>Three AI miners play the same blocks. No wallet needed: your browser holds a key and THAW pays the gas.</li>
            </ol>
            <button className="pill" onClick={() => setShowHow(false)}>
              Got it
            </button>
          </div>
        </div>
      )}

      {toast && <div className={`toast ${toast.tone}`}>{toast.text}</div>}
    </div>
  );
}

function line(e: GameEvent, me?: string) {
  const name = (a: string) => who(a, me);
  switch (e.kind) {
    case 'struck':
      return `${name(e.by)} hit (${e.x},${e.y}) · ${e.hpLeft} HP left`;
    case 'shattered':
      if (e.payout === 0n && e.outcome !== 'refreeze') return `${name(e.by)} · broke an empty block at (${e.x},${e.y})`;
      if (e.outcome === 'jackpot') return `${name(e.by)} · jackpot ${fmtTlofi(e.payout)} at (${e.x},${e.y})`;
      if (e.outcome === 'refreeze') return `${name(e.by)} · refreeze at (${e.x},${e.y})`;
      return `${name(e.by)} · fault line ${fmtTlofi(e.payout)} at (${e.x},${e.y})`;
    case 'blasted':
      return `${name(e.by)} · blast around (${e.x},${e.y})`;
    case 'seeded':
      return `${fmtTlofi(e.amount)} tLOFI frozen into a block`;
  }
}
