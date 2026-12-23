// The three AI miners: who they are and how one of them takes a turn.
// They use the same sponsored path as people. SPONSOR_SECRET_KEY is whichever wallet pays their gas.
import { existsSync, readFileSync } from 'node:fs';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import type { Transaction } from '@mysten/sui/transactions';
import { fromBase64, toBase64 } from '@mysten/sui/utils';
import { explainAbort } from '../lib/guest.ts';
import { sponsor } from '../lib/sponsor.ts';
import {
  type Block,
  blastTx,
  type Charge,
  findCharges,
  findMiner,
  type GlacierState,
  makeClient,
  type Miner,
  neighbours,
  onboardTx,
  regrowTx,
  strikeTx,
  tlofiBalance,
} from '../lib/thaw.ts';
import { boardSummary, type Decision, lastError, think } from './brain.ts';
import { log } from './log.ts';

export const CREW = [
  { name: 'Frostbyte', model: 'openai/gpt-oss-20b', persona: 'a patient sniper. Only takes last hits on rich blocks that have 1 HP left. Dry humour.' },
  { name: 'Avalanche Andy', model: 'openai/gpt-oss-120b', persona: 'loves fault lines and blasts. Goes for clusters of rich blocks. Loud and excited.' },
  { name: 'Permafrost', model: 'qwen/qwen3.8-27b', persona: 'a grinder. Works deep, high-pot blocks from full HP and does not mind refreezes. Calm.' },
];

// Upkeep is a fixed rule, not a model decision: below this share of standing blocks, Permafrost packs one hole a turn.
const REGROW_BELOW = 0.8;
const plans = new Map<string, Decision & { at: number }>();
/** Agent keys: never in the repo or the web folder. */
const KEYS = process.env.THAW_CREW_KEYS ?? '../keys/crew.json';
export const client = makeClient();
export type Agent = (typeof CREW)[number] & { kp: Ed25519Keypair; addr: string };

export function loadCrew(): Agent[] {
  if (!existsSync(KEYS)) throw new Error(`no agent keys at ${KEYS}. Make them with: node scripts/make-crew.ts`);
  const saved = JSON.parse(readFileSync(KEYS, 'utf8')) as Record<string, string>;
  return CREW.map((c) => {
    if (!saved[c.name]) throw new Error(`no key for ${c.name} in ${KEYS}`);
    const kp = Ed25519Keypair.fromSecretKey(saved[c.name]);
    return { ...c, kp, addr: kp.toSuiAddress() };
  });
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

/** One move. `thinkMs` is how long a plan is followed before the model is asked again. Returns true if something landed. */
export async function turn(agent: Agent, state: GlacierState, rivals: string[], thinkMs = 12_000): Promise<boolean> {
  let moved = false;
  let miner: Miner | null = await findMiner(client, agent.addr);
  if (!miner || (await tlofiBalance(client, agent.addr)) < state.fee) {
    await send(agent.kp, onboardTx(!miner));
    miner = await findMiner(client, agent.addr);
    log('joined', { agent: agent.name });
  }
  if (!miner) return moved;
  if (agent.name === 'Permafrost') {
    const holes = state.blocks.filter((b) => b.broken);
    if (holes.length > state.blocks.length * (1 - REGROW_BELOW)) {
      const h = holes[Math.floor(Math.random() * holes.length)];
      try {
        log('regrow', { agent: agent.name, x: h.x, y: h.y, digest: await send(agent.kp, regrowTx(h.id, state.fee)) });
        moved = true;
      } catch (e) {
        log('move_failed', { agent: agent.name, error: (e as Error).message.slice(0, 160) }, 'warn');
      }
    }
  }
  if (miner.frozenUntilMs > Date.now()) return moved;
  const charges = await findCharges(client, agent.addr);
  // Ask the LLM for a new plan at most every thinkMs; between plans, keep working the planned block.
  const plan = plans.get(agent.name);
  const planned = plan && state.blocks.find((b) => b.x === plan.x && b.y === plan.y && !b.broken);
  let decision: Decision;
  if (!charges.length && plan && planned && Date.now() - plan.at < thinkMs) {
    decision = { ...plan, say: plan.say };
  } else {
    const brain = await think(agent.persona, boardSummary(state, miner, charges, rivals), agent.model);
    if (!brain) log('model_failed', { agent: agent.name, error: lastError.slice(0, 160) }, 'warn');
    decision = brain ?? heuristic(state, charges);
    if (decision.action === 'strike') plans.set(agent.name, { ...decision, at: Date.now() });
  }
  const at = (x?: number, y?: number) => state.blocks.find((b) => b.x === x && b.y === y);
  try {
    if (decision.action === 'blast') {
      const c = charges.find((k) => k.x === decision.x && k.y === decision.y) ?? charges[0];
      if (!c) return moved;
      const d = await send(agent.kp, blastTx(c, neighbours(state, c.x, c.y), miner.id));
      log('blast', { agent: agent.name, x: c.x, y: c.y, say: decision.say, digest: d });
      moved = true;
    } else if (decision.action === 'strike') {
      const b = at(decision.x, decision.y);
      const target = b && !b.broken ? b : heuristicTarget(state);
      if (!target) return moved;
      const d = await send(agent.kp, strikeTx(target.id, miner.id, state.fee));
      log('strike', { agent: agent.name, x: target.x, y: target.y, hp: target.hp, say: decision.say, digest: d });
      moved = true;
    }
  } catch (e) {
    log('move_failed', { agent: agent.name, error: (e as Error).message.slice(0, 160) }, 'warn');
  }
  return moved;
}

function heuristicTarget(state: GlacierState) {
  const h = heuristic(state, []);
  return state.blocks.find((b) => b.x === h.x && b.y === h.y && !b.broken);
}
