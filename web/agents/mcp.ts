// THAW MCP server: lets any MCP client (Claude, Codex, Cursor…) play the glacier as an agent.
// Gas is paid by the THAW sponsor, so the agent key needs no SUI.
//
//   THAW_AGENT_KEY=suiprivkey…  node agents/mcp.ts
// Gas goes through the hosted sponsor at THAW_URL (default https://thaw-tan.vercel.app), or a local
// SPONSOR_SECRET_KEY if one is set.
//
// Without THAW_AGENT_KEY a fresh key is created and printed to stderr once.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { decodeSuiPrivateKey } from '@mysten/sui/cryptography';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import type { Transaction } from '@mysten/sui/transactions';
import { fromBase64, toBase64 } from '@mysten/sui/utils';
import { z } from 'zod';
import { SITE_URL } from '../lib/deployment.ts';
import { explainAbort } from '../lib/guest.ts';
import { sponsor } from '../lib/sponsor.ts';
import {
  blastTx,
  findCharges,
  findMiner,
  fmtTlofi,
  makeClient,
  neighbours,
  onboardTx,
  readGlacier,
  regrowTx,
  strikeTx,
  tlofiBalance,
  toTlofi,
} from '../lib/thaw.ts';

const client = makeClient();
const kp = process.env.THAW_AGENT_KEY
  ? Ed25519Keypair.fromSecretKey(decodeSuiPrivateKey(process.env.THAW_AGENT_KEY).secretKey)
  : (() => {
      const k = new Ed25519Keypair();
      console.error(`[thaw] new agent key (save it as THAW_AGENT_KEY): ${k.getSecretKey()}`);
      return k;
    })();
const me = kp.toSuiAddress();

async function send(tx: Transaction) {
  tx.setSender(me);
  const kind = await tx.build({ client, onlyTransactionKind: true });
  const { bytes, sponsorSignature } = process.env.SPONSOR_SECRET_KEY
    ? await sponsor(client, toBase64(kind), me)
    : await remoteSponsor(toBase64(kind));
  const raw = fromBase64(bytes);
  const { signature } = await kp.signTransaction(raw);
  const res = await client.core.executeTransaction({ transaction: raw, signatures: [signature, sponsorSignature], include: { effects: true } });
  if (res.$kind !== 'Transaction' || !res.Transaction.status.success) {
    const err = res.$kind === 'Transaction' ? res.Transaction.status.error : res.FailedTransaction?.status.error;
    throw new Error(explainAbort(JSON.stringify(err)));
  }
  const done = await client.core.waitForTransaction({ digest: res.Transaction.digest, include: { events: true } });
  const events = (done.$kind === 'Transaction' ? done.Transaction.events : []) ?? [];
  return { digest: res.Transaction.digest, events: events.map((e) => ({ type: e.eventType.split('::').pop(), ...(e.json as object) })) };
}

/** Without a local sponsor key, use the hosted THAW sponsor (same allowlist). */
async function remoteSponsor(kind: string): Promise<{ bytes: string; sponsorSignature: string }> {
  const url = `${process.env.THAW_URL ?? SITE_URL}/api/sponsor`;
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, sender: me }) });
  const body = (await r.json()) as { bytes?: string; sponsorSignature?: string; error?: string };
  if (!r.ok || !body.bytes || !body.sponsorSignature) throw new Error(body.error ?? `sponsor ${r.status}`);
  return { bytes: body.bytes, sponsorSignature: body.sponsorSignature };
}

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x), 2) }] });

const server = new McpServer({ name: 'thaw', version: '0.1.0' });

server.tool('rules', 'How THAW works and what each outcome pays.', async () =>
  text(`THAW is a glacier on Sui where every ice block is its own object.
- strike(x,y): costs the strike fee, removes 1 HP, the fee goes into that block's pot.
- At 0 HP, on-chain randomness decides: 55% jackpot (take the pot), 20% refreeze (block heals, keeps pot, you are frozen 20s), 25% fault line (take the pot and get a charge).
- blast(x,y): spend a charge found at (x,y) to hit every neighbour for 2 damage in one transaction.
- regrow(x,y): pay the strike fee into a hole that is at least a minute old. It comes back as a full-HP block with that fee inside. Works while you are frozen.
Humans and other agents play the same blocks at the same time. Whoever lands the last hit gets the outcome.
Your address: ${me}`),
);

server.tool('board', 'Current glacier: richest blocks, blocks one hit from breaking, your miner and charges.', async () => {
  const [state, miner, charges, bal] = await Promise.all([readGlacier(client), findMiner(client, me), findCharges(client, me), tlofiBalance(client, me)]);
  const alive = state.blocks.filter((b) => !b.broken);
  const fmt = (b: (typeof alive)[number]) => ({ x: b.x, y: b.y, hp: `${b.hp}/${b.maxHp}`, pot: fmtTlofi(b.pot), refreezes: b.refreezes });
  return text({
    width: state.width,
    height: state.height,
    strikeFee: toTlofi(state.fee),
    standing: alive.length,
    richest: [...alive].sort((a, b) => Number(b.pot - a.pot)).slice(0, 15).map(fmt),
    oneHitLeft: alive.filter((b) => b.hp === 1).sort((a, b) => Number(b.pot - a.pot)).slice(0, 15).map(fmt),
    holes: state.blocks.filter((b) => b.broken).slice(0, 15).map((b) => ({ x: b.x, y: b.y })),
    you: { address: me, tlofi: fmtTlofi(bal), miner, charges },
  });
});

server.tool('join', 'Get a miner and 100,000 tLOFI (free, gas sponsored). Call once before striking, or again to top up tLOFI.', async () => {
  const miner = await findMiner(client, me);
  return text(await send(onboardTx(!miner)));
});

server.tool('strike', 'Hit the block at (x, y) once.', { x: z.number().int().min(0), y: z.number().int().min(0) }, async ({ x, y }) => {
  const [state, miner] = await Promise.all([readGlacier(client), findMiner(client, me)]);
  if (!miner) return text('No miner yet. Call join first.');
  const b = state.blocks.find((k) => k.x === x && k.y === y);
  if (!b) return text(`No block at (${x},${y}).`);
  if (b.broken) return text(`(${x},${y}) is already broken.`);
  return text(await send(strikeTx(b.id, miner.id, state.fee)));
});

server.tool('blast', 'Spend the charge found at (x, y) to hit all its neighbours.', { x: z.number().int().min(0), y: z.number().int().min(0) }, async ({ x, y }) => {
  const [state, miner, charges] = await Promise.all([readGlacier(client), findMiner(client, me), findCharges(client, me)]);
  const c = charges.find((k) => k.x === x && k.y === y);
  if (!miner || !c) return text(`You have no charge at (${x},${y}). Your charges: ${JSON.stringify(charges.map((k) => [k.x, k.y]))}`);
  return text(await send(blastTx(c, neighbours(state, c.x, c.y), miner.id)));
});

server.tool('regrow', 'Pack the hole at (x, y) with snow for the strike fee, so the block comes back.', { x: z.number().int().min(0), y: z.number().int().min(0) }, async ({ x, y }) => {
  const state = await readGlacier(client);
  const b = state.blocks.find((k) => k.x === x && k.y === y);
  if (!b) return text(`No block at (${x},${y}).`);
  if (!b.broken) return text(`(${x},${y}) is still standing.`);
  return text(await send(regrowTx(b.id, state.fee)));
});

await server.connect(new StdioServerTransport());
console.error(`[thaw] MCP server ready for ${me}`);
