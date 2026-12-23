import { leaderboard } from '@/lib/query.ts';
import { makeClient } from '@/lib/thaw.ts';
import { cached } from '@/lib/wire.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const client = makeClient();

export async function GET() {
  try {
    return cached(await leaderboard(client), 10);
  } catch {
    return Response.json({ error: 'Sui is not answering' }, { status: 503 });
  }
}
