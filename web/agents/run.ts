// THAW agent crew: AI miners that play the same glacier as humans, through the same sponsored path.
// Run: node --env-file=.env.local agents/run.ts [minutes]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import type { Transaction } from '@mysten/sui/transactions';
import { fromBase64, toBase64 } from '@mysten/sui/utils';
import { explainAbort } from '../lib/guest.ts';
import { sponsor } from '../lib/sponsor.ts';
import {
  type Block,
  blastTx,
  type Charge,
  EventStream,
  findCharges,
  findMiner,
  type GlacierState,
  makeClient,
  type Miner,
  neighbours,
  onboardTx,
  readGlacier,
  regrowTx,
  strikeTx,
  tlofiBalance,
} from '../lib/thaw.ts';
import { boardSummary, type Decision, lastError, think } from './brain.ts';

const CREW = [
  { name: 'Frostbyte', model: 'openai/gpt-oss-20b', persona: 'a patient sniper. Only takes last hits on rich blocks that have 1 HP left. Dry humour.' },
  { name: 'Avalanche Andy', model: 'openai/gpt-oss-120b', persona: 'loves fault lines and blasts. Goes for clusters of rich blocks. Loud and excited.' },
  { name: 'Permafrost', model: 'qwen/qwen3.8-27b', persona: 'a grinder. Works deep, high-pot blocks from full HP and does not mind refreezes. Calm.' },
];

const THINK_MS = 12_000;
// Upkeep is a fixed rule, not a model decision: below this share of standing blocks, Permafrost packs one hole a turn.
const REGROW_BELOW = 0.8;
const plans = new Map<string, Decision & { at: number }>();
const KEYS = new URL('./.keys.json', import.meta.url);
const PUBLIC = new URL('../lib/agents.json', import.meta.url);
const client = makeClient();
const minutes = Number(process.argv[2] ?? 30);
const stopAt = Date.now() + minutes * 60_000;

function loadCrew() {
  const saved: Record<string, string> = existsSync(KEYS) ? JSON.parse(readFileSync(KEYS, 'utf8')) : {};
  const crew = CREW.map((c) => {
    const kp = saved[c.name] ? Ed25519Keypair.fromSecretKey(saved[c.name]) : new Ed25519Keypair();
    saved[c.name] = kp.getSecretKey();
    return { ...c, kp, addr: kp.toSuiAddress() };
  });
  writeFileSync(KEYS, JSON.stringify(saved, null, 2));
  writeFileSync(PUBLIC, JSON.stringify(crew.map((c) => ({ name: c.name, address: c.addr })), null, 2) + '\n');
  return crew;
}

async function send(kp: Ed25519Keypair, tx: Transaction) {
  const sender = kp.toSuiAddress();
  tx.setSender(sender);
  const kind = await tx.build({ client, onlyTransactionKind: true });
  const { bytes, sponsorSignature } = await sponsor(client, toBase64(kind), sender);
  const raw = fromBase64(bytes);
  const { signature } = await kp.signTransaction(raw);
  const res = await client.core.executeTransaction({ transaction: raw, signatures: [signature, sponsorSignature], include: { effects: true } });
  if (res.$kind !== 'Transaction' || !res.Transaction.status.success) {
    const err = res.$kind === 'Transaction' ? res.Transaction.status.error : res.FailedTransaction?.status.error;
    throw new Error(explainAbort(JSON.stringify(err)));
  }
  await client.core.waitForTransaction({ digest: res.Transaction.digest });
  return res.Transaction.digest;
}

/** Fallback when the LLM is unavailable: last-hit the richest 1-HP block, else the best pot per HP. */
function heuristic(state: GlacierState, charges: Charge[]): Decision {
  if (charges.length) return { action: 'blast', x: charges[0].x, y: charges[0].y, say: 'Charge ready. Blasting.' };
  const alive = state.blocks.filter((b) => !b.broken);
  const score = (b: Block) => Number(b.pot) / b.hp;
  const best = [...alive].sort((a, b) => score(b) - score(a))[0];
  return best ? { action: 'strike', x: best.x, y: best.y, say: 'Best pot per HP.' } : { action: 'wait', say: 'Nothing left.' };
}

async function turn(agent: ReturnType<typeof loadCrew>[number], state: GlacierState, rivals: string[]) {
  let miner: Miner | null = await findMiner(client, agent.addr);
  if (!miner || (await tlofiBalance(client, agent.addr)) < state.fee) {
    await send(agent.kp, onboardTx(!miner));
    miner = await findMiner(client, agent.addr);
    console.log(`${agent.name}: topped up`);
  }
  if (!miner) return;
  if (agent.name === 'Permafrost') {
    const holes = state.blocks.filter((b) => b.broken);
    if (holes.length > state.blocks.length * (1 - REGROW_BELOW)) {
      const h = holes[Math.floor(Math.random() * holes.length)];
      try {
        console.log(`${agent.name} regrow (${h.x},${h.y}) ${await send(agent.kp, regrowTx(h.id, state.fee))}`);
      } catch (e) {
        console.log(`${agent.name}: ${(e as Error).message.slice(0, 120)}`);
      }
    }
  }
  if (miner.frozenUntilMs > Date.now()) return;
  const charges = await findCharges(client, agent.addr);
  // Ask the LLM for a new plan at most every THINK_MS; between plans, keep working the planned block.
  const plan = plans.get(agent.name);
  const planned = plan && state.blocks.find((b) => b.x === plan.x && b.y === plan.y && !b.broken);
  let decision: Decision;
  if (!charges.length && plan && planned && Date.now() - plan.at < THINK_MS) {
    decision = { ...plan, say: plan.say };
  } else {
    const brain = await think(agent.persona, boardSummary(state, miner, charges, rivals), agent.model);
    if (!brain) console.log(`${agent.name}: brain offline (${lastError.slice(0, 60)}), using heuristic`);
    decision = brain ?? heuristic(state, charges);
    if (decision.action === 'strike') plans.set(agent.name, { ...decision, at: Date.now() });
  }
  const at = (x?: number, y?: number) => state.blocks.find((b) => b.x === x && b.y === y);
  try {
    if (decision.action === 'blast') {
      const c = charges.find((k) => k.x === decision.x && k.y === decision.y) ?? charges[0];
      if (!c) return;
      const d = await send(agent.kp, blastTx(c, neighbours(state, c.x, c.y), miner.id));
      console.log(`${agent.name} BLAST (${c.x},${c.y}) "${decision.say}" ${d}`);
    } else if (decision.action === 'strike') {
      const b = at(decision.x, decision.y);
      const target = b && !b.broken ? b : heuristicTarget(state);
      if (!target) return;
      const d = await send(agent.kp, strikeTx(target.id, miner.id, state.fee));
      console.log(`${agent.name} strike (${target.x},${target.y}) hp${target.hp} "${decision.say}" ${d}`);
    }
  } catch (e) {
    console.log(`${agent.name}: ${(e as Error).message.slice(0, 120)}`);
  }
}

function heuristicTarget(state: GlacierState) {
  const h = heuristic(state, []);
  return state.blocks.find((b) => b.x === h.x && b.y === h.y && !b.broken);
}

const crew = loadCrew();
console.log('crew', crew.map((c) => `${c.name} ${c.addr}`).join('\n     '));
const stream = new EventStream(client);
while (Date.now() < stopAt) {
  const [state, events] = await Promise.all([readGlacier(client), stream.poll().catch(() => [])]);
  if (!state.blocks.some((b) => !b.broken)) {
    console.log('glacier cleared');
    break;
  }
  const crewAddrs = new Set(crew.map((c) => c.addr));
  const rivals = [...new Set(events.slice(0, 15).map((e) => ('by' in e ? e.by : '')).filter((a) => a && !crewAddrs.has(a)))].map((a) => a.slice(0, 8));
  // agents act concurrently: they touch different blocks, so their transactions run in parallel on Sui
  await Promise.all(crew.map((a) => turn(a, state, rivals).catch((e) => console.log(a.name, (e as Error).message.slice(0, 100)))));
  await new Promise((r) => setTimeout(r, 2500 + Math.random() * 2500));
}
