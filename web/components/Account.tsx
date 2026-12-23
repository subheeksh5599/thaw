'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWalletConnection, useWallets } from '@mysten/dapp-kit-react';
import type { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { EXPLORER } from '@/lib/deployment.ts';
import { createGuest, guestLuggage, guestPlayer, importGuest, loadGuest, moveGuest, type Player } from '@/lib/guest.ts';
import { fmtTlofi, makeClient, shortAddr } from '@/lib/thaw.ts';
import { dAppKit, walletPlayer } from '@/lib/wallet.ts';
import { Logo, Token } from './Art';

/** The connected wallet if there is one, otherwise this browser's guest key. */
export function usePlayer() {
  const conn = useWalletConnection({ dAppKit });
  const [guest, setGuest] = useState<Ed25519Keypair | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const read = () => setGuest(loadGuest());
    read();
    setMounted(true);
    // a key restored in the account dialog, or in another tab
    window.addEventListener('storage', read);
    window.addEventListener('thaw:guest', read);
    return () => {
      window.removeEventListener('storage', read);
      window.removeEventListener('thaw:guest', read);
    };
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
          {player.kind === 'guest' && <BackUp />}
          {player.kind === 'wallet' && <MoveGuest wallet={player.address} />}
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
          <Restore />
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

/** The guest key is the only way back to this miner, so say so and make it easy to save. */
function BackUp() {
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <>
      <p className="note hot">This key lives only in this browser. If you clear your site data without a backup, the miner and its coins are gone.</p>
      {secret ? (
        <>
          <code className="secret">{secret}</code>
          <div className="row">
            <button className="link" onClick={() => navigator.clipboard.writeText(secret).then(() => setCopied(true), () => {})}>
              {copied ? 'Copied' : 'Copy key'}
            </button>
            <button className="link" onClick={() => setSecret(null)}>
              Hide
            </button>
          </div>
          <p className="note">Anyone with this key controls the miner. Keep it private. You can also import it into a Sui wallet.</p>
        </>
      ) : (
        <button className="btn small" onClick={() => setSecret(loadGuest()?.getSecretKey() ?? null)}>
          Back up key
        </button>
      )}
    </>
  );
}

function Restore() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button className="link" onClick={() => setOpen(true)}>
        Restore a guest key
      </button>
    );
  }
  return (
    <form
      className="restore"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          importGuest(text);
          window.dispatchEvent(new Event('thaw:guest'));
          setOpen(false);
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <label htmlFor="restore">Paste your guest key</label>
      <input id="restore" type="password" autoComplete="off" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      {loadGuest() && <p className="note hot">This replaces the guest in this browser. Back that one up first if you want it later.</p>}
      {error && (
        <p className="note hot" role="alert">
          {error}
        </p>
      )}
      <button className="btn small" disabled={!text.trim()}>
        Restore
      </button>
    </form>
  );
}

/** Offer to bring this browser's guest miner into the connected wallet. */
function MoveGuest({ wallet }: { wallet: string }) {
  const client = useMemo(() => makeClient(), []);
  const [bag, setBag] = useState<Awaited<ReturnType<typeof guestLuggage>>>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ digest: string; movedMiner: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const guest = loadGuest();
    if (guest) guestLuggage(client, guest.toSuiAddress()).then(setBag, () => {});
  }, [client]);

  if (done) {
    return (
      <p className="receipt">
        {done.movedMiner ? 'Your guest miner is in this wallet now.' : 'Your guest coins and charges are in this wallet now.'}{' '}
        <a href={`${EXPLORER}/tx/${done.digest}`} target="_blank" rel="noreferrer">
          See the transaction
        </a>
      </p>
    );
  }
  if (!bag) return null;
  const parts = [bag.miner && `a miner with ${bag.miner.strikes} strikes`, bag.coins > 0n && `${fmtTlofi(bag.coins)} tLOFI`, bag.charges.length > 0 && `${bag.charges.length} charges`].filter(Boolean);
  return (
    <div className="move">
      <p>Your guest in this browser has {parts.join(', ')}.</p>
      <button
        className="btn small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setDone(await moveGuest(client, loadGuest()!, wallet));
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Moving…' : 'Move it to this wallet'}
      </button>
      {error && (
        <p className="note hot" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
