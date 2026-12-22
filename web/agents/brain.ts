// The LLM "brain" an agent consults to pick its next block. Plain fetch, no SDK.
import type { Block, Charge, GlacierState, Miner } from '../lib/thaw.ts';
import { toTlofi } from '../lib/thaw.ts';

export type Decision = { action: 'strike' | 'blast' | 'wait'; x?: number; y?: number; say: string };

const KEY = process.env.AGENT_LLM_KEY ?? '';
const BASE = process.env.AGENT_LLM_BASE_URL ?? 'https://api.groq.com/openai/v1';
const MODEL = process.env.AGENT_MODEL ?? 'openai/gpt-oss-120b';

export function boardSummary(state: GlacierState, me: Miner | null, charges: Charge[], recentRivals: string[]) {
  const alive = state.blocks.filter((b) => !b.broken);
  const rich = [...alive].sort((a, b) => Number(b.pot - a.pot)).slice(0, 12);
  const nearBreak = alive.filter((b) => b.hp === 1).sort((a, b) => Number(b.pot - a.pot)).slice(0, 12);
  const fmt = (b: Block) => ({ x: b.x, y: b.y, hp: b.hp, maxHp: b.maxHp, pot: Math.round(toTlofi(b.pot)), refreezes: b.refreezes });
  return {
    strikeFee: Math.round(toTlofi(state.fee)),
    blocksStanding: alive.length,
    richest: rich.map(fmt),
    oneHitFromBreaking: nearBreak.map(fmt),
    myCharges: charges.map((c) => ({ x: c.x, y: c.y })),
    me: me ? { strikes: me.strikes, breaks: me.breaks, jackpots: me.jackpots, won: Math.round(toTlofi(me.won)) } : null,
    rivalsActiveJustNow: recentRivals,
  };
}

const RULES = `You are an AI miner in THAW, a glacier on the Sui blockchain where every ice block is its own object.
Rules: each strike costs the strike fee, removes 1 HP, and the fee goes into that block's pot.
When a block hits 0 HP, on-chain randomness decides: 55% jackpot (you take the whole pot), 20% refreeze (block heals to full HP, keeps the pot, you are frozen 20s), 25% fault line (you take the pot and get a charge).
A charge blasts all neighbours of where it was found for 2 damage each, resolving any that break, in one transaction.
Other humans and agents are mining the same blocks right now. Whoever lands the last hit gets the outcome.
Expected value of a last hit is roughly 0.8 x pot. A block with high HP costs many strikes and rivals may snipe it.`;

export async function think(persona: string, summary: ReturnType<typeof boardSummary>, model = MODEL): Promise<Decision | null> {
  if (!KEY) return null;
  const body = {
    model,
    // gpt-oss spends tokens on reasoning first; with a small cap the JSON was cut off and rejected
    max_tokens: 1500,
    ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
    temperature: 0.7,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: `${RULES}\n\nYour persona: ${persona}\nReply with ONLY a JSON object: {"action":"strike"|"blast"|"wait","x":number,"y":number,"say":"one short line in your persona, under 90 characters"}. For blast, x,y must be one of myCharges.`,
      },
      { role: 'user', content: `Board now:\n${JSON.stringify(summary)}` },
    ],
  };
  try {
    const r = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) {
      lastError = `${r.status} ${(await r.text()).slice(0, 120)}`;
      return null;
    }
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    const text = j.choices?.[0]?.message?.content ?? '';
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const d = JSON.parse(m[0]) as Decision;
    if (!['strike', 'blast', 'wait'].includes(d.action)) return null;
    return d;
  } catch (e) {
    lastError = (e as Error).message;
    return null;
  }
}

export let lastError = '';
