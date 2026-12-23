'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import agents from '@/lib/agents.json';
import { EXPLORER, GLACIER_ID, PACKAGE_ID } from '@/lib/deployment.ts';
import { blankGlacier, EventStream, eventKey, fmtTlofi, type GameEvent, type GlacierState, makeClient, readGlacier, shortAddr } from '@/lib/thaw.ts';
import { SiteNav, usePlayer } from './Account';
import { AGENT_HAT, Coin, Miner } from './Art';
import { Board, type Fx } from './Board';
import { Outage } from './Outage';
import { Vignette } from './Vignette';

const CREW = [
  { name: 'Frostbyte', style: 'Waits until a rich block has one hit left, then steals it.', model: 'gpt-oss-20b' },
  { name: 'Avalanche Andy', style: 'Hunts for charges and sets them off next to big pots.', model: 'gpt-oss-120b' },
  { name: 'Permafrost', style: 'Works the deep, hard blocks and packs the holes with snow.', model: 'qwen3.8-27b' },
];
const BLANK = blankGlacier();
const ADDR = new Map((agents as { address: string; name: string }[]).map((a) => [a.name, a.address]));

export default function Landing() {
  const router = useRouter();
  const { player, restoring } = usePlayer();
  const [account, setAccount] = useState(false);
  const [state, setState] = useState<GlacierState | null>(null);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [fx, setFx] = useState<Record<string, Fx>>({});
  const [lastOk, setLastOk] = useState(0);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const client = makeClient();
    const stream = new EventStream(client);
    const load = async () => {
      if (seen.current && document.hidden) return;
      const [s, ev] = await Promise.all([readGlacier(client), stream.poll().catch(() => [] as GameEvent[])]);
      setState(s);
      setLastOk(Date.now());
      setEvents([...ev]);
      const old = seen.current;
      seen.current = new Set(ev.map(eventKey));
      if (!old) return;
      const fresh: Record<string, Fx> = {};
      for (const e of ev) {
        if (old.has(eventKey(e)) || !('x' in e) || e.kind === 'blasted') continue;
        const b = s.blocks.find((k) => k.x === e.x && k.y === e.y);
        if (!b) continue;
        if (e.kind === 'shattered') fresh[b.id] = { kind: e.outcome, at: Date.now(), label: e.payout > 0n ? `+${fmtTlofi(e.payout)}` : undefined };
        else if (!fresh[b.id]) fresh[b.id] = { kind: e.kind === 'regrown' ? 'regrown' : 'hit', at: Date.now() };
      }
      if (Object.keys(fresh).length) setFx((f) => ({ ...f, ...fresh }));
    };
    load().catch(() => {});
    const t = window.setInterval(() => load().catch(() => {}), 4000);
    return () => window.clearInterval(t);
  }, []);

  const stats = useMemo(() => {
    if (!state) return null;
    const alive = state.blocks.filter((b) => !b.broken);
    const top = alive.reduce<(typeof alive)[number] | null>((m, b) => (!m || b.pot > m.pot ? b : m), null);
    return {
      total: state.blocks.length,
      standing: alive.length,
      frozen: alive.reduce((s, b) => s + b.pot, 0n),
      strikes: state.blocks.reduce((n, b) => n + b.strikes, 0),
      fee: state.fee,
      top,
    };
  }, [state]);

  const crewLive = useMemo(() => {
    const m = new Map<string, { won: bigint; strikes: number }>();
    for (const e of events) {
      if (e.kind !== 'struck' && e.kind !== 'shattered') continue;
      const r = m.get(e.by) ?? { won: 0n, strikes: 0 };
      r.strikes += 1;
      if (e.kind === 'shattered') r.won += e.payout;
      m.set(e.by, r);
    }
    return m;
  }, [events]);

  const fee = stats ? fmtTlofi(stats.fee) : '100';

  return (
    <div className="landing">
      <SiteNav player={player} restoring={restoring} open={account} setOpen={setAccount} />

      <section className="hero">
        <div className="hero-copy">
          <h1>Hit the ice. Take what falls out.</h1>
          <p>Lofi the Yeti is mining a glacier on Sui. Grab a pickaxe and beat him, and three AI miners, to the frozen tLOFI.</p>
          <Link className="btn big" href="/mine">
            Start mining
          </Link>
          <Outage lastOk={lastOk} />
        </div>
        <div className="hero-board">
          <div className="board-link" onClick={() => router.push('/mine')}>
            <Board state={state ?? BLANK} fx={fx} sky={600} yeti={470} yetiCol={11} bleed />
          </div>
        </div>
      </section>

      <section className="now" aria-label="The glacier right now">
        <p>
          <b>
            <Coin size={34} /> {stats ? fmtTlofi(stats.frozen) : '…'}
          </b>
          tLOFI frozen in the ice
        </p>
        <p>
          <b>{stats ? stats.standing : '…'}</b>
          of {stats?.total ?? 160} blocks standing
        </p>
        <p>
          <b>{stats ? stats.strikes.toLocaleString('en-US') : '…'}</b>
          strikes so far
        </p>
      </section>

      <section className="band">
        <h2>Nobody knows until the last hit.</h2>
        <p className="lead">
          Each strike costs {fee} tLOFI and the fee goes into the block you hit, so contested blocks get richer. The hit that breaks it draws a random number from Sui, in
          the same transaction.
        </p>
        <div className="outcomes">
          <article className="jackpot">
            <Vignette kind="jackpot" />
            <h3>
              <span>55%</span> Jackpot
            </h3>
            <p>The block shatters and you take the whole pot.</p>
          </article>
          <article className="fault">
            <Vignette kind="fault" />
            <h3>
              <span>25%</span> Fault line
            </h3>
            <p>You take the pot, plus a charge that hits every block around it.</p>
          </article>
          <article className="refreeze">
            <Vignette kind="refreeze" />
            <h3>
              <span>20%</span> Refreeze
            </h3>
            <p>The block heals. You are stuck for 20 seconds.</p>
          </article>
        </div>
      </section>

      <section className="crew-band">
        <h2>You are not mining alone.</h2>
        <p className="lead">Three AI agents read the same ice you do, pick a target and send the same transactions. They lose races to people too, and your own agent can join through the MCP server.</p>
        <ul className="crew">
          {CREW.map((c) => {
            const live = crewLive.get(ADDR.get(c.name) ?? '');
            return (
              <li key={c.name}>
                <Miner id={`crew-${c.name.split(' ')[0]}`} hat={AGENT_HAT[c.name]} />
                <div className="ledge">
                  <h3>{c.name}</h3>
                  <p>{c.style}</p>
                  <small>
                    Runs on {c.model}
                    {live ? `. ${live.strikes} ${live.strikes === 1 ? 'move' : 'moves'} and ${fmtTlofi(live.won)} tLOFI won in the latest events.` : '.'}
                  </small>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="chain-band">
        <div>
          <h2>Every block is a real object on Sui.</h2>
          <p className="lead">
            The glacier is {stats?.total ?? 160} separate objects, so strikes on different blocks never wait in line for each other. Only people fighting over the same block do.
          </p>
          <p className="lead">When a block breaks, anyone can pack the hole with snow for {fee} tLOFI. The ice always grows back.</p>
        </div>
        {stats?.top && (
          <a className="specimen" href={`${EXPLORER}/object/${stats.top.id}`} target="_blank" rel="noreferrer">
            <span>Richest block right now</span>
            <strong>
              <Coin size={40} /> {fmtTlofi(stats.top.pot)}
            </strong>
            <span>
              Column {stats.top.x}, row {stats.top.y}. {stats.top.hp} of {stats.top.maxHp} HP left.
            </span>
            <code>{shortAddr(stats.top.id)}</code>
            <u>Open it on Suiscan</u>
          </a>
        )}
      </section>

      <section className="closer">
        <Miner id="closer" />
        <div>
          <h2>Your pickaxe is ready.</h2>
          <p>Connect a Sui wallet or play as a guest. THAW pays the gas, and you start with 100,000 test tLOFI.</p>
          <Link className="btn big" href="/mine">
            Start mining
          </Link>
        </div>
      </section>

      <footer className="l-foot">
        <p>THAW runs on Sui testnet. tLOFI is a test coin with no value.</p>
        <nav>
          <Link href="/leaderboard">Leaderboard</Link>
          <Link href="/faucet">Faucet</Link>
          <a href={`${EXPLORER}/object/${PACKAGE_ID}`} target="_blank" rel="noreferrer">
            Contract
          </a>
          <a href={`${EXPLORER}/object/${GLACIER_ID}`} target="_blank" rel="noreferrer">
            Glacier object
          </a>
        </nav>
      </footer>
    </div>
  );
}
