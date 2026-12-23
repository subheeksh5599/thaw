// Is THAW playable right now? 200 if yes, 503 with the reasons if not. A scheduled GitHub check reads this.
import { NextResponse } from 'next/server';
import agents from '@/lib/agents.json';
import { BANK_ADDRESS, SPONSOR_ADDRESS } from '@/lib/deployment.ts';
import { lastSeen } from '@/lib/query.ts';
import { makeClient, readGlacier, suiBalance, toTlofi } from '@/lib/thaw.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const client = makeClient();

export async function GET() {
  const problems: string[] = [];
  const read = async <T,>(name: string, f: Promise<T>) => f.catch((e: Error) => (problems.push(`${name}: ${e.message.slice(0, 120)}`), null));
  const [sponsor, bank, glacier, moved] = await Promise.all([
    read('sponsor balance', suiBalance(client, SPONSOR_ADDRESS)),
    read('bank balance', suiBalance(client, BANK_ADDRESS)),
    read('glacier', readGlacier(client)),
    read('last AI move', lastSeen(agents.map((a) => a.address))),
  ]);
  const standing = glacier?.blocks.filter((b) => !b.broken) ?? [];
  const idleMin = moved === null ? null : Math.round((Date.now() - moved) / 60_000);
  if (sponsor !== null && sponsor < 100_000_000n) problems.push('the website gas wallet is almost empty');
  if (bank !== null && bank < 500_000_000n) problems.push('the keeper wallet is almost empty');
  if (idleMin !== null && idleMin > 20) problems.push(`no AI miner has moved for ${idleMin} minutes`);
  if (glacier && standing.length < glacier.blocks.length / 2) problems.push('more than half of the glacier is holes');
  return NextResponse.json(
    {
      ok: problems.length === 0,
      problems,
      sponsorSui: sponsor === null ? null : Number(sponsor) / 1e9,
      keeperSui: bank === null ? null : Number(bank) / 1e9,
      minutesSinceAiMove: idleMin,
      standing: glacier ? `${standing.length}/${glacier.blocks.length}` : null,
      tlofiFrozen: glacier ? Math.round(toTlofi(standing.reduce((s, b) => s + b.pot, 0n))) : null,
    },
    { status: problems.length ? 503 : 200, headers: { 'cache-control': 'public, s-maxage=20' } },
  );
}
