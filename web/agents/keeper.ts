// The always-on process behind THAW: AI miners around the clock, pots and holes refilled, gas wallets topped up.
// It holds the bank key and the miners' keys. It has no admin rights over the contract.
// Run: SPONSOR_SECRET_KEY=<bank key> node agents/keeper.ts
// KEEPER_STANDBY=1 on a second machine: it stays quiet until the first one has been silent for 5 minutes.
import { getFaucetHost, requestSuiFromFaucetV3 } from '@mysten/sui/faucet';
import { SITE_URL, SPONSOR_ADDRESS } from '../lib/deployment.ts';
import { BANK_FLOOR, HOLE_SHARE, LEASE_MS, moveDelay, POT_TARGET, standbyMayAct, topUp, UPKEEP_MS, wantsFaucet } from '../lib/pace.ts';
import { lastSeen } from '../lib/query.ts';
import { loadSponsor } from '../lib/sponsor.ts';
import { EventStream, eventKey, readGlacier, suiBalance, toTlofi } from '../lib/thaw.ts';
import { packHoles, seedPots, sendSui } from '../lib/upkeep.ts';
import { client, loadCrew, turn } from './crew.ts';
import { alert, clearAlert, log } from './log.ts';

const STANDBY = process.env.KEEPER_STANDBY === '1';
const bank = loadSponsor();
const bankAddr = bank.toSuiAddress();
const crew = loadCrew();
const crewAddrs = new Set(crew.map((c) => c.addr));
const stream = new EventStream(client);
const sui = (m: bigint) => Number(m) / 1e9;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let bankBal = 0n;
let lastHuman = 0;
let lastFaucet = 0;
let lastOk = Date.now();
let lastMove = Date.now();
let leaseUntil = 0;
let siteFails = 0;
let oldHoles = new Set<string>();
let seen: Set<string> | null = null;

// A hung connection would stop everything silently. Exit and let systemd start a fresh process.
setInterval(() => {
  if (Date.now() - lastOk < 5 * 60_000) return;
  alert('stuck', 'The keeper made no progress for 5 minutes and is restarting.').finally(() => process.exit(1));
}, 30_000);

async function job(name: string, f: () => Promise<Record<string, unknown> | null>) {
  try {
    const out = await f();
    if (out) log(name, out);
  } catch (e) {
    log(`${name}_failed`, { error: (e as Error).message.slice(0, 300) }, 'warn');
  }
}

async function checkSite() {
  const r = await fetch(`${SITE_URL}/api/health`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  // while this keeper is on duty, a report that the AI miners are idle is about itself, so read the reasons
  const body = (await r?.json().catch(() => null)) as { problems?: string[] } | null;
  if (r?.ok) {
    siteFails = 0;
    await clearAlert('site', 'The website is healthy again.');
  } else if (++siteFails >= 2) {
    await alert('site', `The website is not healthy: ${body?.problems?.join('; ') || `no answer (${r?.status ?? 'unreachable'})`}`);
  }
}

async function upkeep() {
  bankBal = await suiBalance(client, bankAddr);
  if (wantsFaucet(bankBal, lastFaucet, Date.now())) {
    lastFaucet = Date.now();
    // the faucet wants a proof of work that can take minutes on a small server, so the game carries on meanwhile
    job('faucet', async () => {
      const r = await requestSuiFromFaucetV3({ host: getFaucetHost('testnet'), recipient: bankAddr, timeout: 10 * 60_000 });
      return { sui: sui(BigInt(r.amountMist)), digest: r.digest };
    });
  }
  await job('top_up', async () => {
    const have = await suiBalance(client, SPONSOR_ADDRESS);
    const add = topUp(have, bankBal);
    return add ? { had: sui(have), added: sui(add), digest: await sendSui(client, bank, SPONSOR_ADDRESS, add) } : null;
  });
  const { blocks, fee, paused } = await readGlacier(client);
  const holes = blocks.filter((b) => b.broken);
  if (!paused) {
    await job('pack_holes', async () => {
      // only holes that were already open last round, so none can be too fresh
      const ripe = holes.filter((b) => oldHoles.has(b.id));
      oldHoles = new Set(holes.map((b) => b.id));
      return holes.length > blocks.length * HOLE_SHARE ? packHoles(client, bank, ripe, fee) : null;
    });
    await job('fill_pots', async () => {
      const total = blocks.reduce((s, b) => s + (b.broken ? 0n : b.pot), 0n);
      if (total >= POT_TARGET) return null;
      const r = await seedPots(client, bank, blocks, 30);
      return r && { left: Math.round(toTlofi(total)), added: r.total, blocks: r.count, digest: r.digest };
    });
  }
  bankBal = await suiBalance(client, bankAddr);
  if (bankBal < BANK_FLOOR) await alert('bank', `The keeper wallet is down to ${sui(bankBal).toFixed(2)} SUI. AI miners are stopped. Send testnet SUI to ${bankAddr}`);
  else await clearAlert('bank', 'The keeper wallet has gas again.');
  if (!paused && Date.now() - lastMove > 20 * 60_000) await alert('idle', 'No AI miner has landed a move for 20 minutes.');
  else await clearAlert('idle', 'The AI miners are moving again.');
  await checkSite();
  log('status', { bank: sui(bankBal), standing: blocks.length - holes.length, of: blocks.length, paused });
}

log('start', { bank: bankAddr, sponsor: SPONSOR_ADDRESS, standby: STANDBY, alerts: Boolean(process.env.ALERT_URL) });
let nextUpkeep = 0;
for (let i = 0; ; i++) {
  let wait = 20_000;
  try {
    if (STANDBY && Date.now() >= leaseUntil) {
      const last = await lastSeen([...crewAddrs]);
      lastOk = Date.now();
      if (!standbyMayAct(leaseUntil, last, Date.now())) {
        await sleep(60_000);
        continue;
      }
      leaseUntil = Date.now() + LEASE_MS;
      await alert('standby', 'The main keeper is silent. The standby has taken over.');
    }
    if (Date.now() >= nextUpkeep) {
      nextUpkeep = Date.now() + UPKEEP_MS;
      await upkeep();
    }
    const [state, events] = await Promise.all([readGlacier(client), stream.poll().catch(() => [])]);
    const others = events.filter((e) => 'by' in e && !crewAddrs.has(e.by));
    if (seen && others.some((e) => !seen!.has(eventKey(e)))) lastHuman = Date.now();
    seen = new Set(others.map(eventKey));
    lastOk = Date.now();

    const delay = state.paused ? null : moveDelay(bankBal, lastHuman, Date.now());
    if (delay !== null) {
      const busy = delay < 10_000;
      const rivals = busy ? [...new Set(others.slice(0, 15).map((e) => ('by' in e ? e.by.slice(0, 8) : '')))] : [];
      // when idle, follow a plan until its block breaks (or 10 minutes) to stay inside the free model quota
      const moved = await turn(crew[i % crew.length], state, rivals, busy ? 30_000 : 10 * 60_000);
      if (moved) lastMove = Date.now();
      // nothing landed (frozen, or beaten to the block): let the next miner try soon, without hammering the model
      wait = moved ? delay : Math.min(delay, 8_000);
    }
  } catch (e) {
    log('loop_failed', { error: (e as Error).message.slice(0, 300) }, 'warn');
  }
  await sleep(wait);
}
