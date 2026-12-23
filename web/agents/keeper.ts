// The always-on process behind THAW: AI miners around the clock, pots and holes refilled, gas wallets topped up.
// It holds the bank key and the miners' keys. It has no admin rights over the contract.
// Run: SPONSOR_SECRET_KEY=<bank key> node agents/keeper.ts
import { getFaucetHost, requestSuiFromFaucetV3 } from '@mysten/sui/faucet';
import { SPONSOR_ADDRESS } from '../lib/deployment.ts';
import { HOLE_SHARE, moveDelay, POT_TARGET, topUp, UPKEEP_MS, wantsFaucet } from '../lib/pace.ts';
import { loadSponsor } from '../lib/sponsor.ts';
import { EventStream, eventKey, readGlacier, suiBalance, toTlofi } from '../lib/thaw.ts';
import { packHoles, seedPots, sendSui } from '../lib/upkeep.ts';
import { client, loadCrew, turn } from './crew.ts';

const bank = loadSponsor();
const bankAddr = bank.toSuiAddress();
const crew = loadCrew();
const crewAddrs = new Set(crew.map((c) => c.addr));
const stream = new EventStream(client);
const sui = (m: bigint) => (Number(m) / 1e9).toFixed(3);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

let bankBal = 0n;
let lastHuman = 0;
let lastFaucet = 0;
let lastOk = Date.now();
let oldHoles = new Set<string>();
let seen: Set<string> | null = null;

// A hung connection would stop everything silently. Exit and let systemd start a fresh process.
setInterval(() => {
  if (Date.now() - lastOk > 5 * 60_000) {
    log('no progress for 5 minutes, restarting');
    process.exit(1);
  }
}, 30_000);

async function job(name: string, f: () => Promise<string | null>) {
  try {
    const out = await f();
    if (out) log(`${name}: ${out}`);
  } catch (e) {
    log(`${name} failed: ${(e as Error).message.slice(0, 200)}`);
  }
}

async function upkeep() {
  bankBal = await suiBalance(client, bankAddr);
  if (wantsFaucet(bankBal, lastFaucet, Date.now())) {
    lastFaucet = Date.now();
    // the faucet wants a proof of work that can take minutes on a small server, so the game carries on meanwhile
    job('faucet', async () => {
      const r = await requestSuiFromFaucetV3({ host: getFaucetHost('testnet'), recipient: bankAddr, timeout: 10 * 60_000 });
      return `+${sui(BigInt(r.amountMist))} SUI ${r.digest}`;
    });
  }
  await job('sponsor', async () => {
    const have = await suiBalance(client, SPONSOR_ADDRESS);
    const add = topUp(have, bankBal);
    return add ? `${sui(have)} SUI, +${sui(add)} ${await sendSui(client, bank, SPONSOR_ADDRESS, add)}` : null;
  });
  const { blocks } = await readGlacier(client);
  const holes = blocks.filter((b) => b.broken);
  await job('holes', async () => {
    // only holes that were already open last round, so none can be too fresh
    const ripe = holes.filter((b) => oldHoles.has(b.id));
    oldHoles = new Set(holes.map((b) => b.id));
    if (holes.length <= blocks.length * HOLE_SHARE) return null;
    const r = await packHoles(client, bank, ripe);
    return r && `packed ${r.count} ${r.digest}`;
  });
  await job('pots', async () => {
    const total = blocks.reduce((s, b) => s + (b.broken ? 0n : b.pot), 0n);
    if (total >= POT_TARGET) return null;
    const r = await seedPots(client, bank, blocks, 30);
    return r && `${Math.round(toTlofi(total)).toLocaleString('en-US')} tLOFI left, +${r.total.toLocaleString('en-US')} in ${r.count} blocks ${r.digest}`;
  });
  bankBal = await suiBalance(client, bankAddr);
  log(`bank ${sui(bankBal)} SUI, ${blocks.length - holes.length}/${blocks.length} standing`);
}

log(`keeper up. bank ${bankAddr}, sponsor ${SPONSOR_ADDRESS}`);
let nextUpkeep = 0;
for (let i = 0; ; i++) {
  let wait = 20_000;
  try {
    if (Date.now() >= nextUpkeep) {
      nextUpkeep = Date.now() + UPKEEP_MS;
      await upkeep();
    }
    const [state, events] = await Promise.all([readGlacier(client), stream.poll().catch(() => [])]);
    const others = events.filter((e) => 'by' in e && !crewAddrs.has(e.by));
    if (seen && others.some((e) => !seen!.has(eventKey(e)))) lastHuman = Date.now();
    seen = new Set(others.map(eventKey));
    lastOk = Date.now();

    const delay = moveDelay(bankBal, lastHuman, Date.now());
    if (delay !== null) {
      const busy = delay < 10_000;
      const rivals = busy ? [...new Set(others.slice(0, 15).map((e) => ('by' in e ? e.by.slice(0, 8) : '')))] : [];
      // when idle, follow a plan until its block breaks (or 10 minutes) to stay inside the free model quota
      const moved = await turn(crew[i % crew.length], state, rivals, busy ? 30_000 : 10 * 60_000);
      // nothing landed (frozen, or beaten to the block): let the next miner try soon, without hammering the model
      wait = moved ? delay : Math.min(delay, 8_000);
    }
  } catch (e) {
    log(`loop: ${(e as Error).message.slice(0, 200)}`);
  }
  await sleep(wait);
}
