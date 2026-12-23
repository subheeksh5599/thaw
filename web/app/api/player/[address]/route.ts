import { playerMoves } from '@/lib/query.ts';
import { cached } from '@/lib/wire.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!/^0x[0-9a-f]{64}$/.test(address)) return Response.json({ error: 'not a Sui address' }, { status: 400 });
  try {
    return cached(await playerMoves(address), 5);
  } catch {
    return Response.json({ error: 'Sui is not answering' }, { status: 503 });
  }
}
