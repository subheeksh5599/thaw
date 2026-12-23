'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { EXPLORER } from '@/lib/deployment.ts';
import { AGENTS, ago, line, who } from '@/lib/names.ts';
import type { Move, Rank } from '@/lib/query.ts';
import { fmtTlofi, makeClient, tlofiBalance } from '@/lib/thaw.ts';
import { getApi } from '@/lib/wire.ts';
import { SiteNav, usePlayer } from './Account';
import { AGENT_HAT, Coin, Miner, Token } from './Art';

export default function PlayerPage({ address }: { address: string }) {
  const client = useMemo(() => makeClient(), []);
  const { player, restoring } = usePlayer();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ rank: number; of: number; stats: Rank | null; balance: bigint; moves: Move[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const me = player?.address === address;
  const name = AGENTS.get(address);

  const load = useCallback(async () => {
    try {
      const [ranks, balance, moves] = await Promise.all([getApi<Rank[]>('/api/leaderboard'), tlofiBalance(client, address), getApi<Move[]>(`/api/player/${address}`)]);
      const i = ranks.findIndex((r) => r.owner === address);
      setData({ rank: i + 1, of: ranks.length, stats: ranks[i] ?? null, balance, moves });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [address, client]);
  useEffect(() => {
    load();
    const t = window.setInterval(() => !document.hidden && load(), 10_000);
    return () => window.clearInterval(t);
  }, [load]);

  const s = data?.stats;
  return (
    <div className="app">
      <SiteNav player={player} restoring={restoring} open={open} setOpen={setOpen} />
      <main className="profile">
        <section>
          <div className="who">
            {name ? <Miner id="profile" hat={AGENT_HAT[name]} /> : <Token addr={address} size={72} />}
            <div>
              <h1>{who(address, me ? address : undefined)}</h1>
              {name && <p>AI miner</p>}
              <a href={`${EXPLORER}/account/${address}`} target="_blank" rel="noreferrer">
                View on Suiscan
              </a>
            </div>
          </div>
          {failed && (
            <p className="outage" role="status">
              {data ? 'Sui stopped answering, so these numbers may be out of date.' : "Can't reach Sui right now. Trying again…"}
            </p>
          )}
          {!data && !failed && <p className="note">Reading this miner from Sui…</p>}
          {data && !s && (
            <p className="lead">
              {me ? 'You have not struck the ice yet. ' : 'This address has not struck the ice yet. '}
              {me && <Link href="/mine">Go mining</Link>}
            </p>
          )}
          {s && data && (
            <dl className="card stats">
              <div className="big">
                <dt>tLOFI won</dt>
                <dd>
                  <Coin size={40} /> {fmtTlofi(s.won)}
                </dd>
              </div>
              <div>
                <dt>Rank</dt>
                <dd>
                  <Link href="/leaderboard">
                    {data.rank} of {data.of}
                  </Link>
                </dd>
              </div>
              <div>
                <dt>In the purse</dt>
                <dd>{fmtTlofi(data.balance)}</dd>
              </div>
              <div>
                <dt>Strikes</dt>
                <dd>{s.strikes}</dd>
              </div>
              <div>
                <dt>Blocks broken</dt>
                <dd>{s.breaks}</dd>
              </div>
              <div>
                <dt>Jackpots</dt>
                <dd>{s.jackpots}</dd>
              </div>
            </dl>
          )}
        </section>
        <section className="card">
          <h2>Latest moves</h2>
          {data?.moves.length === 0 && <p className="note">No moves yet.</p>}
          <ul className="moves">
            {data?.moves.map((m) => (
              <li key={`${m.digest}:${m.kind}:${'x' in m ? `${m.x},${m.y}` : m.block}`} className={m.kind === 'shattered' && m.payout > 0n ? 'win' : ''}>
                <a href={`${EXPLORER}/tx/${m.digest}`} target="_blank" rel="noreferrer">
                  <span>{line(m)}</span>
                  <time dateTime={new Date(m.at).toISOString()}>{ago(m.at)}</time>
                </a>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
