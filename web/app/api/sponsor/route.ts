import { NextResponse } from 'next/server';
import { sponsor } from '@/lib/sponsor.ts';
import { makeClient } from '@/lib/thaw.ts';

export const runtime = 'nodejs';

const client = makeClient();
const hits = new Map<string, number[]>();
const LIMIT = 40; // sponsored transactions per address per minute

export async function POST(req: Request) {
  try {
    const { kind, sender } = (await req.json()) as { kind?: string; sender?: string };
    if (!kind || !sender || !/^0x[0-9a-f]{64}$/.test(sender)) {
      return NextResponse.json({ error: 'kind and sender are required' }, { status: 400 });
    }
    const now = Date.now();
    const recent = (hits.get(sender) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= LIMIT) return NextResponse.json({ error: 'slow down' }, { status: 429 });
    hits.set(sender, [...recent, now]);
    const out = await sponsor(client, kind, sender);
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
