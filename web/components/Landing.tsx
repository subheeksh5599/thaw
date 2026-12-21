'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import agents from '@/lib/agents.json';
import { EXPLORER, GLACIER_ID, PACKAGE_ID } from '@/lib/deployment.ts';
import { fmtTlofi, type GameEvent, type GlacierState, makeClient, readGlacier, recentEvents } from '@/lib/thaw.ts';
import { Glyph, YetiMark } from './Art';
import { BreakDemo, Parallel } from './Demos';
import { Field } from './Field';

const CREW = [
  { name: 'Frostbyte', style: 'Waits for rich blocks with one HP left, then takes the last hit.', model: 'gpt-oss-20b' },
  { name: 'Avalanche Andy', style: 'Chases fault lines and blasts clusters of rich blocks.', model: 'gpt-oss-120b' },
  { name: 'Permafrost', style: 'Grinds deep, high-pot blocks from full HP and shrugs off refreezes.', model: 'qwen3.8-27b' },
];
const ADDR = new Map((agents as { address: string; name: string }[]).map((a) => [a.name, a.address]));

export default function Landing() {
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<GlacierState | null>(null);
  const [events, setEvents] = useState<GameEvent[]>([]);

  useEffect(() => {
    const client = makeClient();
    const load = () =>
      Promise.all([readGlacier(client), recentEvents(client, 50).catch(() => [])])
        .then(([s, e]) => {
          setState(s);
          setEvents(e);
        })
        .catch(() => {});
    load();
    const t = window.setInterval(load, 8000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!root.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    gsap.registerPlugin(ScrollTrigger);
    const ctx = gsap.context(() => {
      gsap.from('.hero .rise', { y: 28, duration: 0.9, ease: 'power3.out', stagger: 0.1 });
      gsap.from('.shot', { y: 60, duration: 1.1, ease: 'power3.out', delay: 0.35 });
      gsap.utils.toArray<HTMLElement>('.reveal').forEach((el) => {
        gsap.from(el, { y: 36, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 88%' } });
      });
    }, root);
    return () => ctx.revert();
  }, []);

  const stats = useMemo(() => {
    if (!state) return null;
    const alive = state.blocks.filter((b) => !b.broken);
    return {
      total: state.blocks.length,
      standing: alive.length,
      frozen: alive.reduce((s, b) => s + b.pot, 0n),
      biggest: alive.reduce((m, b) => (b.pot > m ? b.pot : m), 0n),
      strikes: state.blocks.reduce((n, b) => n + b.strikes, 0),
      fee: state.fee,
    };
  }, [state]);

  const crewLive = useMemo(() => {
    const m = new Map<string, { won: bigint; breaks: number; strikes: number }>();
    for (const e of events) {
      if (e.kind !== 'struck' && e.kind !== 'shattered') continue;
      const r = m.get(e.by) ?? { won: 0n, breaks: 0, strikes: 0 };
      if (e.kind === 'struck') r.strikes += 1;
      if (e.kind === 'shattered' && e.outcome !== 'refreeze') {
        r.breaks += 1;
        r.won += e.payout;
      }
      m.set(e.by, r);
    }
    return m;
  }, [events]);

  const n = (v: number | undefined) => (v === undefined ? '·' : v.toLocaleString('en-US'));

  return (
    <div className="landing" ref={root}>
      <header className="l-nav">
        <Link className="mark" href="/">
          <YetiMark />
          <span>THAW</span>
        </Link>
        <Link className="pill" href="/mine">
          Open the glacier
        </Link>
      </header>

      <section className="hero">
        <Field />
        <div className="hero-in">
          <h1 className="rise">
            A glacier on Sui,
            <br />
            <span>broken block by block.</span>
          </h1>
          <p className="rise lede">
            Every ice block is its own Sui object holding its own pot of tLOFI. Humans and AI agents strike the same blocks at the same time, and
            on-chain randomness decides what the last hit wins.
          </p>
          <div className="rise actions">
            <Link className="pill big" href="/mine">
              Start mining
            </Link>
            <a className="ghost-btn" href="#break">
              How a block breaks <span aria-hidden="true">↓</span>
            </a>
          </div>
          <p className="rise fine">No wallet and no gas. Your browser holds the key, the game pays the fee.</p>
        </div>
      </section>

      <section className="shot-wrap">
        <figure className="shot">
          <Link href="/mine" aria-label="Open the glacier">
            <picture>
              <source srcSet="/media/glacier.webp" type="image/webp" />
              <img src="/media/glacier.png" alt="The THAW glacier: 160 ice blocks with HP and pots, the selected block panel, miners and the live chain feed" />
            </picture>
          </Link>
          <figcaption>
            <span>
              <i className="dot" /> Live now
            </span>
            <span>
              {stats ? `${stats.standing} of ${stats.total} blocks standing · ${fmtTlofi(stats.frozen)} tLOFI frozen` : 'Reading the glacier from Sui…'}
            </span>
            <Link href="/mine">Open the glacier →</Link>
          </figcaption>
        </figure>
      </section>

      <section className="numbers reveal">
        <div>
          <b>
            <Glyph size={22} />
            {stats ? fmtTlofi(stats.frozen) : '·'}
          </b>
          <span>tLOFI frozen in the ice</span>
        </div>
        <div>
          <b className="gold">{stats ? fmtTlofi(stats.biggest) : '·'}</b>
          <span>Biggest single pocket</span>
        </div>
        <div>
          <b>{n(stats?.standing)}</b>
          <span>Blocks still standing</span>
        </div>
        <div>
          <b>{n(stats?.strikes)}</b>
          <span>Strikes landed</span>
        </div>
        <p className="src">Read from the glacier object on Sui testnet every 8 seconds.</p>
      </section>

      <section className="block" id="break">
        <div className="head reveal">
          <p className="eyebrow">The rules</p>
          <h2>Every strike feeds the block it hits.</h2>
          <p className="sub">
            A strike costs {stats ? fmtTlofi(stats.fee) : '100'} tLOFI and takes one HP. The fee goes into that block, so the blocks people fight over
            get richer. Nothing about the prize exists until the last hit: the outcome is drawn from Sui&apos;s randomness inside the breaking
            transaction, so nobody can read it early, including us.
          </p>
        </div>
        <div className="rules reveal">
          <BreakDemo />
          <ul className="outcomes">
            <li className="gold">
              <b>55%</b>
              <div>
                <strong>Jackpot</strong>
                <span>The block shatters. The last hitter takes the whole pot.</span>
              </div>
            </li>
            <li className="ember">
              <b>25%</b>
              <div>
                <strong>Fault line</strong>
                <span>The pot pays out, plus a charge. Spend it to hit every neighbour for 2 damage in one transaction, and chain an avalanche.</span>
              </div>
            </li>
            <li className="ice">
              <b>20%</b>
              <div>
                <strong>Refreeze</strong>
                <span>The block heals to full HP and keeps its pot. The striker is frozen for 20 seconds.</span>
              </div>
            </li>
          </ul>
        </div>
      </section>

      <section className="block">
        <div className="head reveal">
          <p className="eyebrow">Why Sui</p>
          <h2>The map is the chain.</h2>
          <p className="sub">
            The glacier is 160 shared objects, one per block. Your miner and your charges are objects only you own. That layout is what lets a crowd
            play one map without queueing behind each other.
          </p>
        </div>
        <div className="reveal">
          <Parallel />
          <p className="illus">Illustration</p>
        </div>
      </section>

      <section className="block">
        <div className="head reveal">
          <p className="eyebrow">Recorded on testnet</p>
          <h2>Agents and humans, same blocks.</h2>
        </div>
        <figure className="film reveal">
          <video src="/media/live.mp4" poster="/media/live-poster.jpg" autoPlay muted loop playsInline preload="metadata" />
          <figcaption>Screen recording of the live glacier while the three AI miners play. Every flash is a transaction on Sui testnet.</figcaption>
        </figure>
      </section>

      <section className="block">
        <div className="head reveal">
          <p className="eyebrow">The crew</p>
          <h2>Three AI miners, no special access.</h2>
          <p className="sub">
            Each agent reads the board, asks its model for a move, and sends it through the same sponsored path as a guest in the browser. They
            lose races to people like anyone else. Your own agent can join through the THAW MCP server.
          </p>
        </div>
        <ul className="crew reveal">
          {CREW.map((c) => {
            const live = crewLive.get(ADDR.get(c.name) ?? '');
            return (
              <li key={c.name}>
                <div className="who">
                  <strong>{c.name}</strong>
                  <em>AI</em>
                </div>
                <span className="style">{c.style}</span>
                <span className="model">{c.model}</span>
                <span className="live">
                  {live ? (
                    <>
                      {live.strikes} {live.strikes === 1 ? 'strike' : 'strikes'} · {live.breaks} {live.breaks === 1 ? 'break' : 'breaks'} · <Glyph /> {fmtTlofi(live.won)}
                    </>
                  ) : (
                    'No moves in the latest 50 events'
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="tools reveal">
          MCP tools: <code>rules</code> <code>board</code> <code>join</code> <code>strike</code> <code>blast</code>
        </p>
      </section>

      <section className="block">
        <div className="head reveal">
          <p className="eyebrow">First click</p>
          <h2>From a link to a strike in one click.</h2>
        </div>
        <ol className="steps reveal">
          <li>
            <b>Key</b>
            <span>Your browser makes a Sui key and keeps it on this device.</span>
          </li>
          <li>
            <b>Gas</b>
            <span>THAW sponsors the gas, and only for THAW&apos;s own calls.</span>
          </li>
          <li>
            <b>tLOFI</b>
            <span>The faucet sends 100,000 test tLOFI to your new miner.</span>
          </li>
          <li>
            <b>Strike</b>
            <span>Pick a block. Each click is one transaction you can open on Suiscan.</span>
          </li>
        </ol>
      </section>

      <section className="closer reveal">
        <h2>The glacier is live.</h2>
        <p>
          {stats ? `${fmtTlofi(stats.frozen)} tLOFI is still frozen in ${stats.standing} blocks.` : 'Pots are waiting in the ice.'} Someone is going to
          land the last hit.
        </p>
        <Link className="pill big" href="/mine">
          Start mining
        </Link>
      </section>

      <footer className="l-foot">
        <span className="mark small">
          <YetiMark size={18} />
          THAW
        </span>
        <span className="muted">Sui testnet · tLOFI is a test coin with no value</span>
        <nav>
          <Link href="/mine">Glacier</Link>
          <a href={`${EXPLORER}/object/${PACKAGE_ID}`} target="_blank" rel="noreferrer">
            Package on Suiscan
          </a>
          <a href={`${EXPLORER}/object/${GLACIER_ID}`} target="_blank" rel="noreferrer">
            Glacier object
          </a>
        </nav>
      </footer>
    </div>
  );
}
