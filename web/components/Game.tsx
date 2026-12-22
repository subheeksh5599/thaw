'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import agents from '@/lib/agents.json';
import { EXPLORER } from '@/lib/deployment.ts';
import { executeSponsored } from '@/lib/guest.ts';
import {
  blankGlacier,
  blastTx,
  type Block,
  type Charge,
  EventStream,
  eventKey,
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
  regrowTx,
  shortAddr,
  strikeTx,
  tlofiBalance,
} from '@/lib/thaw.ts';
import { SiteNav, usePlayer } from './Account';
import { Coin, Token } from './Art';
import { Board, type Fx, type Rival } from './Board';

const AGENTS = new Map((agents as { address: string; name: string }[]).map((a) => [a.address, a.name]));
type Tone = 'ok' | 'bad' | 'gold' | 'ember';

function who(addr: string, me?: string) {
  if (me && addr === me) return 'You';
  return AGENTS.get(addr) ?? shortAddr(addr);
}

const BLANK = blankGlacier();

export default function Game() {
  const client = useMemo(() => makeClient(), []);
  const stream = useMemo(() => new EventStream(client), [client]);
  const { player, restoring, asGuest } = usePlayer();
  const [account, setAccount] = useState(false);
  const [state, setState] = useState<GlacierState | null>(null);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [miner, setMiner] = useState<Miner | null>(null);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [balance, setBalance] = useState<bigint>(0n);
  const [fx, setFx] = useState<Record<string, Fx>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: Tone; tx?: string } | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [showHow, setShowHow] = useState(false);
  const [live, setLive] = useState<Record<string, Rival & { at: number }>>({});
  const holePick = useRef<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const seen = useRef<Set<string>>(new Set());
  const first = useRef(true);
  const me = player?.address;
  const meRef = useRef(me);
  meRef.current = me;

  // Switching between guest and wallet is switching players: never show one's numbers for the other.
  useEffect(() => {
    setMiner(null);
    setCharges([]);
    setBalance(0n);
    setLoaded(null);
  }, [me]);

  const say = useCallback((text: string, tone: Tone = 'ok', tx?: string) => {
    setToast({ text, tone, tx });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), tx ? 7000 : 4200);
  }, []);

  const refreshBoard = useCallback(async () => {
    const [s, ev] = await Promise.all([readGlacier(client), stream.poll()]);
    setState(s);
    setEvents([...ev]);
    const fresh: Record<string, Fx> = {};
    const moved: Record<string, Rival & { at: number }> = {};
    for (const e of ev) {
      const k = eventKey(e);
      if (seen.current.has(k)) continue;
      seen.current.add(k);
      if (first.current || !('x' in e)) continue;
      const block = s.blocks.find((b) => b.x === e.x && b.y === e.y);
      if (!block) continue;
      if (!moved[e.by]) moved[e.by] = { addr: e.by, name: AGENTS.get(e.by) ?? e.by, x: e.x, y: e.y, at: Date.now() };
      if (e.kind === 'struck' && !fresh[block.id]) fresh[block.id] = { kind: 'hit', at: Date.now() };
      if (e.kind === 'regrown') fresh[block.id] = { kind: 'regrown', at: Date.now(), label: 'Snowed in' };
      if (e.kind === 'shattered') {
        const won = e.payout > 0n ? `+${fmtTlofi(e.payout)}` : 'Empty';
        fresh[block.id] = { kind: e.outcome, at: Date.now(), label: e.outcome === 'refreeze' ? 'Refrozen' : won };
      }
    }
    first.current = false;
    if (Object.keys(fresh).length) setFx((f) => ({ ...f, ...fresh }));
    if (Object.keys(moved).length) setLive((l) => ({ ...l, ...moved }));
  }, [client, stream]);

  const refreshMe = useCallback(async () => {
    if (!me) return;
    const [m, c, bal] = await Promise.all([findMiner(client, me), findCharges(client, me), tlofiBalance(client, me)]);
    if (meRef.current !== me) return;
    setLoaded(me);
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
    if (!state || (block && (!block.broken || holePick.current === block.id))) return;
    const alive = state.blocks.filter((b) => !b.broken);
    const best = [...alive].sort((a, b) => Number(b.pot - a.pot) || a.hp - b.hp)[0];
    if (best) setSelected(best.id);
  }, [state, block]);

  const start = useCallback(async () => {
    setBusy('Making your miner…');
    try {
      const p = player ?? asGuest();
      const [m, bal] = await Promise.all([findMiner(client, p.address), tlofiBalance(client, p.address)]);
      const needs = bal < (state?.fee ?? 1n);
      if (!m || needs) {
        const { digest } = await executeSponsored(client, p, onboardTx(!m, needs));
        await client.core.waitForTransaction({ digest });
        say(needs ? 'Pickaxe ready. 100,000 tLOFI claimed for you.' : 'Pickaxe ready.', 'ok', digest);
      }
      setTimeout(() => refreshMe().catch(() => {}), 600);
    } catch (e) {
      say((e as Error).message, 'bad');
    } finally {
      setBusy(null);
    }
  }, [asGuest, client, player, refreshMe, say, state]);

  const strike = useCallback(
    async (b: Block) => {
      if (!player || !miner || !state) return say('Start mining first.', 'bad');
      if (miner.frozenUntilMs > Date.now()) return say('Frozen. Wait for the thaw.', 'bad');
      if (balance < state.fee) return say('Out of tLOFI. Get more at the faucet.', 'bad');
      setPending((p) => new Set(p).add(b.id));
      try {
        const { digest } = await executeSponsored(client, player, strikeTx(b.id, miner.id, state.fee));
        const tx = await client.core.waitForTransaction({ digest, include: { events: true } });
        const evs = (tx.$kind === 'Transaction' ? tx.Transaction.events : []) ?? [];
        const sh = evs.find((e) => e.eventType.endsWith('::Shattered'));
        if (sh) {
          const j = sh.json as Record<string, string>;
          const out = Number(j.outcome);
          const pay = BigInt(j.payout ?? 0);
          if (out === 0) say(pay > 0n ? `Jackpot! +${fmtTlofi(pay)} tLOFI` : 'Cracked it. This one was empty.', 'gold', digest);
          else if (out === 1) say('Refrozen. The block healed and you are stuck for 20 seconds.', 'bad', digest);
          else say(`Fault line! +${fmtTlofi(pay)} tLOFI and a charge`, 'ember', digest);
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
    [balance, client, miner, player, refreshBoard, refreshMe, say, state],
  );

  const blast = useCallback(
    async (c: Charge) => {
      if (!player || !miner || !state) return;
      setBusy('Blasting…');
      try {
        const { digest } = await executeSponsored(client, player, blastTx(c, neighbours(state, c.x, c.y), miner.id));
        const tx = await client.core.waitForTransaction({ digest, include: { events: true } });
        const evs = (tx.$kind === 'Transaction' ? tx.Transaction.events : []) ?? [];
        const broke = evs.filter((e) => e.eventType.endsWith('::Shattered'));
        const won = broke.reduce((s, e) => s + BigInt((e.json as Record<string, string>).payout ?? 0), 0n);
        say(broke.length ? `Avalanche! ${broke.length} ${broke.length === 1 ? 'block' : 'blocks'}, +${fmtTlofi(won)} tLOFI` : 'The blast hit every neighbour.', 'ember', digest);
      } catch (e) {
        say((e as Error).message, 'bad');
      } finally {
        setBusy(null);
        refreshBoard().catch(() => {});
        refreshMe().catch(() => {});
      }
    },
    [client, miner, player, refreshBoard, refreshMe, say, state],
  );

  const regrow = useCallback(
    async (b: Block) => {
      if (!player || !miner || !state) return say('Start mining first.', 'bad');
      if (balance < state.fee) return say('Out of tLOFI. Get more at the faucet.', 'bad');
      setBusy('Packing snow…');
      try {
        const { digest } = await executeSponsored(client, player, regrowTx(b.id, state.fee));
        await client.core.waitForTransaction({ digest });
        holePick.current = null;
        say(`The block is back, with ${fmtTlofi(state.fee)} tLOFI inside.`, 'ok', digest);
      } catch (e) {
        say((e as Error).message, 'bad');
      } finally {
        setBusy(null);
        refreshBoard().catch(() => {});
        refreshMe().catch(() => {});
      }
    },
    [balance, client, miner, player, refreshBoard, refreshMe, say, state],
  );

  // First click selects, a click on the selected block strikes it.
  const act = useRef<(b: Block) => void>(() => {});
  act.current = (b) => {
    if (b.id !== selected) {
      holePick.current = b.broken ? b.id : null;
      setSelected(b.id);
    } else if (!b.broken && miner && !pending.has(b.id)) strike(b);
  };
  const onPick = useCallback((b: Block) => act.current(b), []);
  const onMove = useCallback(
    (dx: number, dy: number) => {
      if (!state || !block) return;
      const next = state.blocks.find((b) => b.x === block.x + dx && b.y === block.y + dy);
      if (!next) return;
      holePick.current = next.broken ? next.id : null;
      setSelected(next.id);
    },
    [block, state],
  );

  // Space or Enter strikes the selected block.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && block && !block.broken && !(e.target as HTMLElement).closest?.('button, a')) {
        e.preventDefault();
        if (!pending.has(block.id)) strike(block);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [block, pending, strike]);

  // On a phone the glacier scrolls sideways: start with the selected block in view.
  const scroller = useRef<HTMLDivElement>(null);
  const ready = Boolean(state && block);
  useEffect(() => {
    const el = scroller.current;
    if (!ready || !el || !state || !block) return;
    el.scrollLeft = ((block.x + 0.5) / state.width) * el.scrollWidth - el.clientWidth / 2;
    // only when the board first appears
  }, [ready]);

  const rivals = useMemo(() => {
    const cut = Math.floor(now / 5000) * 5000 - 45_000;
    return Object.values(live).filter((r) => r.addr !== me && r.at > cut);
  }, [live, me, Math.floor(now / 5000)]);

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
    return [...m.entries()].sort((a, b) => (b[1].won > a[1].won ? 1 : -1)).slice(0, 5);
  }, [events]);

  const waiting = restoring || Boolean(me && loaded !== me);
  const startLabel = busy ?? (waiting ? 'Finding your miner…' : player ? 'Start mining' : 'Play as a guest');
  const broke = Boolean(miner && state && balance < state.fee);
  const frozenLeft = miner ? Math.max(0, miner.frozenUntilMs - now) : 0;
  const fee = fmtTlofi(state?.fee ?? 0n);
  const strikeLabel =
    frozenLeft > 0 ? `Frozen for ${Math.ceil(frozenLeft / 1000)}s` : block && pending.has(block.id) ? (player?.kind === 'wallet' ? 'Approve it in your wallet…' : 'Striking…') : `Strike for ${fee} tLOFI`;

  return (
    <div className="app">
      <SiteNav player={player} restoring={restoring} open={account} setOpen={setAccount}>
        <button className="link" onClick={() => setShowHow(true)}>
          Rules
        </button>
        {miner && (
          <Link className="purse" href="/faucet" title="Your tLOFI. Get more at the faucet.">
            <Coin size={20} /> {fmtTlofi(balance)}
          </Link>
        )}
      </SiteNav>

      <main className="main">
        <section className="scene">
          <div className="scroller" ref={scroller}>
            {state ? (
              <Board
                state={state}
                fx={fx}
                charges={charges}
                rivals={rivals}
                pending={pending}
                selected={selected}
                onPick={onPick}
                onBlast={blast}
                onMove={onMove}
              />
            ) : (
              <Board state={BLANK} />
            )}
          </div>
          <dl className="tally">
            <div>
              <dt>Frozen in the ice</dt>
              <dd>
                <Coin size={20} /> {stats ? fmtTlofi(stats.frozen) : '…'}
              </dd>
            </div>
            <div>
              <dt>Biggest pot</dt>
              <dd>{stats ? fmtTlofi(stats.biggest) : '…'}</dd>
            </div>
            <div>
              <dt>Blocks standing</dt>
              <dd>{stats ? `${stats.alive} of ${stats.total}` : '…'}</dd>
            </div>
          </dl>
        </section>

        <aside className="side">
          <div className="card target">
            {!state ? (
              <p className="note">Reading the glacier from Sui…</p>
            ) : block?.broken ? (
              <>
                <h2>An open hole</h2>
                <p>
                  Pack it with snow and the block comes back at {block.maxHp} HP with your {fee} tLOFI inside. Holes need to be a minute old.
                </p>
                {miner ? (
                  <button className="btn wide" disabled={!!busy} onClick={() => regrow(block)}>
                    {busy ?? `Pack snow for ${fee} tLOFI`}
                  </button>
                ) : (
                  <button className="btn wide" onClick={start} disabled={!!busy || waiting}>
                    {startLabel}
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="prize">
                  <Coin size={46} />
                  <strong>{block ? fmtTlofi(block.pot) : '…'}</strong>
                </div>
                {block && (
                  <div className="health">
                    <span className="pips" aria-hidden="true">
                      {Array.from({ length: block.maxHp }).map((_, i) => (
                        <i key={i} className={i < block.hp ? 'on' : ''} />
                      ))}
                    </span>
                    {block.hp === 1 ? 'The next hit breaks it' : `${block.hp} hits to break`}
                  </div>
                )}
                {broke ? (
                  <Link className="btn wide" href="/faucet">
                    Get tLOFI
                  </Link>
                ) : miner ? (
                  <button className="btn wide" disabled={!block || frozenLeft > 0 || pending.has(block.id)} onClick={() => block && strike(block)}>
                    {strikeLabel}
                  </button>
                ) : (
                  <button className="btn wide" onClick={start} disabled={!!busy || waiting}>
                    {startLabel}
                  </button>
                )}
                {!player && !restoring && (
                  <>
                    <button className="link center" onClick={() => setAccount(true)}>
                      Or connect your wallet
                    </button>
                    <p className="note">THAW pays the gas either way. A guest key is made in this browser.</p>
                  </>
                )}
                {!miner && !waiting && player?.kind === 'wallet' && <p className="note">{balance >= (state?.fee ?? 1n) ? 'One approval makes your miner.' : 'One approval makes your miner and claims 100,000 tLOFI.'}</p>}
                {frozenLeft > 0 && <p className="note">You can still pack holes with snow while you wait.</p>}
                <div className="odds" role="img" aria-label="Odds on the last hit: 55% jackpot, 25% fault line, 20% refreeze">
                  <span className="o-jackpot">
                    <b>55%</b> Jackpot
                  </span>
                  <span className="o-fault">
                    <b>25%</b> Fault
                  </span>
                  <span className="o-refreeze">
                    <b>20%</b> Freeze
                  </span>
                </div>
              </>
            )}
            {charges.length > 0 && (
              <p className="note hot">
                {charges.length === 1 ? 'You have a charge.' : `You have ${charges.length} charges.`} Click the orange bolt on the glacier to blast the blocks around it.
              </p>
            )}
            {miner && (
              <dl className="mine">
                <div>
                  <dt>Strikes</dt>
                  <dd>{miner.strikes}</dd>
                </div>
                <div>
                  <dt>Breaks</dt>
                  <dd>{miner.breaks}</dd>
                </div>
                <div>
                  <dt>Won</dt>
                  <dd>{fmtTlofi(miner.won)}</dd>
                </div>
              </dl>
            )}
          </div>

          <div className="card">
            <h2>Recent winners</h2>
            {miners.length === 0 && <p className="note">Nobody has broken a block in the latest events.</p>}
            <ul className="miners">
              {miners.map(([a, r]) => (
                <li key={a}>
                  <Token addr={a} name={AGENTS.get(a)} />
                  <span className="name">
                    {who(a, me)}
                    {AGENTS.has(a) && <em>AI</em>}
                  </span>
                  <span className="won">
                    <Coin size={15} /> {fmtTlofi(r.won)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="card feed-card">
            <h2>Latest on chain</h2>
            <ul className="feed">
              {events.filter((e) => e.kind !== 'seeded').slice(0, 20).map((e) => (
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

      {showHow && <HowTo fee={fee} close={() => setShowHow(false)} />}
      <div className="toasts" aria-live="polite">
        {toast && (
          <div className={`toast ${toast.tone}`}>
            {toast.text}
            {toast.tx && (
              <a href={`${EXPLORER}/tx/${toast.tx}`} target="_blank" rel="noreferrer">
                See transaction
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function HowTo({ fee, close }: { fee: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="sheet" onClose={close} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <h2>How THAW works</h2>
      <ul>
        <li>Pick a block, then click it again to strike. Each strike costs {fee} tLOFI, and the fee goes into that block.</li>
        <li>The last hit decides what happens. 55% of the time you take the pot. 25% of the time you also get a charge. 20% of the time the block heals and you freeze for 20 seconds.</li>
        <li>A charge hits every block around it for 2 damage at once.</li>
        <li>Holes can be packed with snow after a minute, so the glacier never runs out.</li>
        <li>Coloured tokens on the ice are other players, including three AI miners.</li>
      </ul>
      <button className="btn" onClick={() => ref.current?.close()}>
        Got it
      </button>
    </dialog>
  );
}

function line(e: GameEvent, me?: string) {
  if (e.kind === 'seeded') return `${fmtTlofi(e.amount)} tLOFI frozen into a block`;
  const name = who(e.by, me);
  const at = `(${e.x}, ${e.y})`;
  switch (e.kind) {
    case 'struck':
      return `${name} hit ${at}, ${e.hpLeft} HP left`;
    case 'regrown':
      return `${name} packed ${at} with snow`;
    case 'blasted':
      return `${name} set off a charge at ${at}`;
    case 'shattered':
      if (e.outcome === 'refreeze') return `${name} got frozen at ${at}`;
      if (e.payout === 0n) return `${name} broke ${at}, it was empty`;
      return `${name} won ${fmtTlofi(e.payout)} at ${at}${e.outcome === 'fault' ? ' and a charge' : ''}`;
  }
}
