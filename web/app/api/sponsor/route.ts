import { NextResponse } from 'next/server';
import { Limiter } from '@/lib/limit.ts';
import { foreignOrigin } from '@/lib/origin.ts';
import { sponsor } from '@/lib/sponsor.ts';
import { makeClient } from '@/lib/thaw.ts';

export const runtime = 'nodejs';

const client = makeClient();
// Addresses are free to make, so the network address is limited too.
const perPlayer = new Limiter(40, 60_000);
const perIp = new Limiter(80, 60_000);
const perIpHour = new Limiter(1200, 60 * 60_000);

export async function POST(req: Request) {
  if (foreignOrigin(req)) return NextResponse.json({ error: 'THAW only pays for moves made on its own site.' }, { status: 403 });
  try {
    const { kind, sender } = (await req.json()) as { kind?: string; sender?: string };
    if (!kind || !sender || kind.length > 20_000 || !/^0x[0-9a-f]{64}$/.test(sender)) {
      return NextResponse.json({ error: 'kind and sender are required' }, { status: 400 });
    }
    // Vercel sets this header itself; a client cannot fake it
    const ip = req.headers.get('x-real-ip') ?? 'local';
    if (!perPlayer.take(sender) || !perIp.take(ip) || !perIpHour.take(ip)) {
      return NextResponse.json({ error: 'Too many moves at once. Wait a minute and try again.' }, { status: 429 });
    }
    return NextResponse.json(await sponsor(client, kind, sender));
  } catch (e) {
    const m = (e as Error).message;
    if (/gas selection|insufficient SUI/i.test(m)) {
      return NextResponse.json({ error: 'THAW has run out of gas money for now. It refills every 10 minutes. Nothing was sent.' }, { status: 503 });
    }
    return NextResponse.json({ error: m }, { status: 400 });
  }
}
