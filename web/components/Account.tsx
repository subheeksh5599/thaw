'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWalletConnection, useWallets } from '@mysten/dapp-kit-react';
import type { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { EXPLORER } from '@/lib/deployment.ts';
import { createGuest, guestPlayer, loadGuest, type Player } from '@/lib/guest.ts';
import { shortAddr } from '@/lib/thaw.ts';
import { dAppKit, walletPlayer } from '@/lib/wallet.ts';
import { Logo, Token } from './Art';

/** The connected wallet if there is one, otherwise this browser's guest key. */
export function usePlayer() {
  const conn = useWalletConnection({ dAppKit });
  const [guest, setGuest] = useState<Ed25519Keypair | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setGuest(loadGuest());
    setMounted(true);
  }, []);
  const walletAddress = conn.account?.address;
  // While a saved wallet is being restored, don't flash the guest.
  const restoring = !mounted || conn.isReconnecting;
  const player = useMemo<Player | null>(() => {
    if (walletAddress) return walletPlayer(walletAddress);
    return guest && !restoring ? guestPlayer(guest) : null;
  }, [walletAddress, guest, restoring]);
  const asGuest = useCallback((): Player => {
    const kp = loadGuest() ?? createGuest();
    setGuest(kp);
    return guestPlayer(kp);
  }, []);
  return { player, restoring, asGuest };
}

export function SiteNav({ player, restoring, children, open, setOpen }: { player: Player | null; restoring: boolean; children?: React.ReactNode; open: boolean; setOpen: (v: boolean) => void }) {
  const path = usePathname();
  return (
    <header className="nav">
      <Link href="/" className="home" aria-label="THAW home">
        <Logo size={42} />
      </Link>
      <nav className="links">
        <Link href="/mine" aria-current={path === '/mine' ? 'page' : undefined}>
          Mine
        </Link>
        <Link href="/leaderboard" aria-current={path === '/leaderboard' ? 'page' : undefined}>
          Leaderboard
        </Link>
        <Link href="/faucet" aria-current={path === '/faucet' ? 'page' : undefined}>
          Faucet
        </Link>
      </nav>
      <div className="nav-r">
        {children}
        {player && (
          <button className="me" onClick={() => setOpen(true)} aria-label={`Account ${shortAddr(player.address)}`}>
            <Token addr={player.address} size={26} />
            <span>{player.kind === 'guest' ? 'Guest' : shortAddr(player.address)}</span>
          </button>
        )}
        {player?.kind !== 'wallet' && (
          <button className="btn small" onClick={() => setOpen(true)} disabled={restoring}>
            Connect wallet
          </button>
        )}
      </div>
      {open && <AccountDialog player={player} close={() => setOpen(false)} />}
    </header>
  );
}

function AccountDialog({ player, close }: { player: Player | null; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const wallets = useWallets({ dAppKit });
  const conn = useWalletConnection({ dAppKit });
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => ref.current?.showModal(), []);

  const connect = async (wallet: (typeof wallets)[number]) => {
    setError(null);
    setOpening(wallet.name);
    try {
      await dAppKit.connectWallet({ wallet });
      ref.current?.close();
    } catch (e) {
      const m = (e as Error).message;
      setError(/reject|denied|declin|cancel|closed/i.test(m) ? 'The wallet was closed before it connected.' : `${wallet.name} said: ${m}`);
    } finally {
      setOpening(null);
    }
  };

  return (
    <dialog ref={ref} className="sheet account" aria-label="Account" onClose={close} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      {player && (
        <section>
          <h2>{player.kind === 'wallet' ? conn.wallet?.name : 'Playing as a guest'}</h2>
          <code>{player.address}</code>
          <div className="row">
            <Link className="link" href={`/player/${player.address}`} onClick={() => ref.current?.close()}>
              Your stats
            </Link>
            <button
              className="link"
              onClick={() =>
                navigator.clipboard.writeText(player.address).then(
                  () => setCopied(true),
                  () => setError('The browser blocked copying. Select the address instead.'),
                )
              }
            >
              {copied ? 'Copied' : 'Copy address'}
            </button>
            <a className="link" href={`${EXPLORER}/account/${player.address}`} target="_blank" rel="noreferrer">
              View on Suiscan
            </a>
            {player.kind === 'wallet' && (
              <button className="link" onClick={() => dAppKit.disconnectWallet().then(() => ref.current?.close(), (e: Error) => setError(e.message))}>
                Disconnect
              </button>
            )}
          </div>
          {player.kind === 'guest' && <p className="note">This key lives only in this browser. It stays here if you connect a wallet, and comes back when you disconnect.</p>}
        </section>
      )}
      {player?.kind !== 'wallet' && (
        <section>
          <h2>Connect a Sui wallet</h2>
          <ul className="wallets">
            {wallets.map((w) => (
              <li key={w.name}>
                <button onClick={() => connect(w)} disabled={!!opening}>
                  <img src={w.icon} alt="" width={34} height={34} />
                  {w.name}
                  {opening === w.name && <small>Approve it in the wallet…</small>}
                </button>
              </li>
            ))}
          </ul>
          {wallets.length === 0 && (
            <p>
              No Sui wallet found in this browser.{' '}
              <a href="https://slush.app" target="_blank" rel="noreferrer">
                Get Slush
              </a>
            </p>
          )}
          <p className="note">THAW runs on Sui testnet and pays the gas. Your wallet asks you to approve every strike.</p>
        </section>
      )}
      {error && (
        <p className="note hot" role="alert">
          {error}
        </p>
      )}
      <button className="btn small" onClick={() => ref.current?.close()}>
        Close
      </button>
    </dialog>
  );
}
