'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AGENTS, who } from '@/lib/names.ts';
import type { Rank } from '@/lib/query.ts';
import { fmtTlofi } from '@/lib/thaw.ts';
import { getApi } from '@/lib/wire.ts';
import { SiteNav, usePlayer } from './Account';
import { Coin, Token } from './Art';

const SHOWN = 100;

export default function Leaderboard() {
  const { player, restoring } = usePlayer();
  const [open, setOpen] = useState(false);
  const [ranks, setRanks] = useState<Rank[] | null>(null);
  const [failed, setFailed] = useState(false);
  const me = player?.address;

  const load = useCallback(async () => {
    try {
      setRanks(await getApi<Rank[]>('/api/leaderboard'));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(() => !document.hidden && load(), 15_000);
    return () => window.clearInterval(t);
  }, [load]);

  const mine = ranks?.findIndex((r) => r.owner === me) ?? -1;
  return (
    <div className="app">
      <SiteNav player={player} restoring={restoring} open={open} setOpen={setOpen} />
      <main className="ranks">
        <h1>Leaderboard</h1>
        <p className="lead">
          Every miner who has struck the ice, by tLOFI won. Read straight from the miner objects on Sui.
          {mine >= 0 && ` You are number ${mine + 1} of ${ranks!.length}.`}
        </p>
        {failed && (
          <p className="outage" role="status">
            {ranks ? "Sui stopped answering, so this list may be out of date." : "Can't reach Sui right now. Trying again…"}
          </p>
        )}
        {!ranks && !failed && <p className="note">Reading miners from Sui…</p>}
        {ranks && (
          <div className="card table">
            <table>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Miner</th>
                  <th scope="col">Won</th>
                  <th scope="col">Breaks</th>
                  <th scope="col" className="wide-only">
                    Jackpots
                  </th>
                  <th scope="col" className="wide-only">
                    Strikes
                  </th>
                </tr>
              </thead>
              <tbody>
                {ranks.map((r, i) =>
                  i < SHOWN || r.owner === me ? (
                    <tr key={r.owner} className={r.owner === me ? 'me-row' : ''}>
                      <td>{i + 1}</td>
                      <td>
                        <Link href={`/player/${r.owner}`}>
                          <Token addr={r.owner} name={AGENTS.get(r.owner)} />
                          <span>{who(r.owner, me)}</span>
                          {AGENTS.has(r.owner) && <em>AI</em>}
                        </Link>
                      </td>
                      <td>
                        <Coin size={16} /> {fmtTlofi(r.won)}
                      </td>
                      <td>{r.breaks}</td>
                      <td className="wide-only">{r.jackpots}</td>
                      <td className="wide-only">{r.strikes}</td>
                    </tr>
                  ) : null,
                )}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
