'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import agents from '@/lib/agents.json';
import { COIN_TYPE, EXPLORER, FAUCET_ID } from '@/lib/deployment.ts';
import { executeSponsored, type Player } from '@/lib/guest.ts';
import { type Claim, fmtTlofi, makeClient, onboardTx, recentClaims, shortAddr, tlofiBalance } from '@/lib/thaw.ts';
import { SiteNav, usePlayer } from './Account';
import { Coin, Token } from './Art';

const AGENTS = new Map((agents as { address: string; name: string }[]).map((a) => [a.address, a.name]));

function ago(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function Faucet() {
  const client = useMemo(() => makeClient(), []);
  const { player, restoring, asGuest } = usePlayer();
  const [open, setOpen] = useState(false);
  const [balance, setBalance] = useState<{ of: string; raw: bigint } | null>(null);
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Claim | null>(null);
  const [error, setError] = useState<string | null>(null);
  const me = player?.address;

  const refresh = useCallback(async () => {
    await Promise.all([
      me && tlofiBalance(client, me).then((raw) => setBalance({ of: me, raw })),
      recentClaims(client).then(setClaims),
    ]);
  }, [client, me]);

  useEffect(() => {
    refresh().catch(() => {});
    const t = window.setInterval(() => refresh().catch(() => {}), 8000);
    return () => window.clearInterval(t);
  }, [refresh]);

  const claim = async (who: Player) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const { digest } = await executeSponsored(client, who, onboardTx(false));
      // the receipt shows what the chain recorded, not what we expected
      const r = await client.core.waitForTransaction({ digest, include: { balanceChanges: true } });
      if (r.$kind !== 'Transaction') throw new Error('The claim failed on chain.');
      const got = r.Transaction.balanceChanges.find((c) => c.address === who.address && c.coinType === COIN_TYPE);
      setDone({ digest, at: Number(r.Transaction.timestampMs ?? Date.now()), by: who.address, amount: BigInt(got?.amount ?? 0) });
      refresh().catch(() => {});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <SiteNav player={player} restoring={restoring} open={open} setOpen={setOpen} />
      <main className="faucet">
        <section>
          <h1>Get tLOFI</h1>
          <p className="lead">Every claim mints 100,000 test tLOFI straight to your address. THAW pays the gas, so you don&apos;t need any SUI.</p>

          <div className="card">
            {player ? (
              <>
                <dl className="to">
                  <div>
                    <dt>{player.kind === 'wallet' ? 'Your wallet' : 'Your guest key'}</dt>
                    <dd>
                      <Token addr={player.address} size={26} /> {shortAddr(player.address)}
                    </dd>
                  </div>
                  <div>
                    <dt>Balance</dt>
                    <dd>
                      <Coin size={22} /> {balance?.of === me ? fmtTlofi(balance!.raw) : '…'}
                    </dd>
                  </div>
                </dl>
                <button className="btn wide" onClick={() => claim(player)} disabled={busy}>
                  {!busy ? 'Claim 100,000 tLOFI' : player.kind === 'wallet' ? 'Approve it in your wallet…' : 'Claiming…'}
                </button>
              </>
            ) : (
              <>
                <button className="btn wide" onClick={() => setOpen(true)} disabled={restoring || busy}>
                  Connect wallet
                </button>
                <button className="link center" onClick={() => claim(asGuest())} disabled={restoring || busy}>
                  {busy ? 'Claiming…' : 'Claim with a guest key instead'}
                </button>
              </>
            )}
            <div aria-live="polite">
              {done && (
                <p className="receipt">
                  <strong>+{fmtTlofi(done.amount)} tLOFI received.</strong>{' '}
                  <a href={`${EXPLORER}/tx/${done.digest}`} target="_blank" rel="noreferrer">
                    See the transaction
                  </a>{' '}
                  or <Link href="/mine">go mining</Link>.
                </p>
              )}
              {error && <p className="note hot">{error}</p>}
            </div>
          </div>

          <p className="note">
            tLOFI has no value.{' '}
            <a href={`${EXPLORER}/object/${FAUCET_ID}`} target="_blank" rel="noreferrer">
              See the faucet contract
            </a>
            . Need testnet SUI for something else? Use{' '}
            <a href="https://faucet.sui.io" target="_blank" rel="noreferrer">
              Sui&apos;s own faucet
            </a>
            .
          </p>
        </section>

        <section className="card">
          <h2>Latest claims on chain</h2>
          {!claims && <p className="note">Reading claims from Sui…</p>}
          {claims?.length === 0 && <p className="note">No claims in the history this node keeps.</p>}
          <ul className="claims">
            {claims?.map((c) => (
              <li key={c.digest}>
                <a href={`${EXPLORER}/tx/${c.digest}`} target="_blank" rel="noreferrer">
                  <Token addr={c.by} name={AGENTS.get(c.by)} />
                  <span>{c.by === me ? 'You' : (AGENTS.get(c.by) ?? shortAddr(c.by))}</span>
                  <b>+{fmtTlofi(c.amount)}</b>
                  <time dateTime={new Date(c.at).toISOString()}>{ago(c.at)}</time>
                </a>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
