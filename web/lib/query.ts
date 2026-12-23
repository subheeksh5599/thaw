// Reads that need an index (every miner, one player's history). They run on the server behind app/api, where one
// answer is cached for everyone. THAW keeps no database: the leaderboard is the Miner objects themselves.
import { GLACIER_ID, GRAPHQL_URL, MINER_TYPE, PACKAGE_ID, REGISTRY_ID, TYPES_PACKAGE_ID } from './deployment.ts';
import { type Client, type GameEvent, parseEvent } from './thaw.ts';

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15_000),
  });
  const j = (await r.json()) as { data?: T; errors?: { message: string }[] };
  if (!j.data || j.errors?.length) throw new Error(j.errors?.[0]?.message ?? `GraphQL ${r.status}`);
  return j.data;
}

export type Rank = { owner: string; won: bigint; strikes: number; breaks: number; jackpots: number };
type MinerNode = { owner?: { address?: { address: string } }; asMoveObject?: { contents?: { json: Record<string, string> } } };

/** Add up miners by owner and sort by tLOFI won, then by breaks. */
export function rankMiners(nodes: MinerNode[]): Rank[] {
  const by = new Map<string, Rank>();
  for (const node of nodes) {
    const owner = node.owner?.address?.address;
    const j = node.asMoveObject?.contents?.json;
    if (!owner || !j || j.glacier !== GLACIER_ID) continue;
    const r = by.get(owner) ?? { owner, won: 0n, strikes: 0, breaks: 0, jackpots: 0 };
    r.won += BigInt(j.won);
    r.strikes += Number(j.strikes);
    r.breaks += Number(j.breaks);
    r.jackpots += Number(j.jackpots);
    by.set(owner, r);
  }
  return [...by.values()].filter((r) => r.strikes > 0).sort((a, b) => (a.won === b.won ? b.breaks - a.breaks || b.strikes - a.strikes : a.won < b.won ? 1 : -1));
}

/** All miners. If the GraphQL index is down, the on-chain registry of miners is walked on a fullnode instead. */
export async function leaderboard(client: Client): Promise<Rank[]> {
  return rankMiners(await fromIndex().catch(() => fromRegistry(client)));
}

async function fromIndex(): Promise<MinerNode[]> {
  const nodes: MinerNode[] = [];
  let after: string | null = null;
  // 50 a page; 40 pages is far more miners than testnet has
  for (let page = 0; page < 40; page++) {
    const d: { objects: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: MinerNode[] } } = await gql(
      `query($type: String!, $after: String) {
        objects(first: 50, after: $after, filter: { type: $type }) {
          pageInfo { hasNextPage endCursor }
          nodes { owner { ... on AddressOwner { address { address } } } asMoveObject { contents { json } } }
        }
      }`,
      { type: MINER_TYPE, after },
    );
    nodes.push(...d.objects.nodes);
    if (!d.objects.pageInfo.hasNextPage) break;
    after = d.objects.pageInfo.endCursor;
  }
  return nodes;
}

export async function fromRegistry(client: Client): Promise<MinerNode[]> {
  const reg = await client.core.getObject({ objectId: REGISTRY_ID, include: { json: true } });
  const table = ((reg.object.json as { miners: { id: string | { id: string } } }).miners.id);
  const parentId = typeof table === 'string' ? table : table.id;
  const entries: string[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof client.core.listDynamicFields>> = await client.core.listDynamicFields({ parentId, cursor, limit: 50 });
    entries.push(...page.dynamicFields.map((f) => f.fieldId));
    cursor = page.hasNextPage ? page.cursor : null;
  } while (cursor && entries.length < 2000);
  const read = async (ids: string[]) => {
    const pages = [];
    for (let i = 0; i < ids.length; i += 50) pages.push(client.core.getObjects({ objectIds: ids.slice(i, i + 50), include: { json: true } }));
    return (await Promise.all(pages)).flatMap((p) => p.objects.flatMap((o) => (o instanceof Error || !o.json ? [] : [o.json as Record<string, string>])));
  };
  const owners = new Map((await read(entries)).map((f) => [f.value, f.name]));
  return (await read([...owners.keys()])).map((json) => ({ owner: { address: { address: owners.get(json.id) ?? '' } }, asMoveObject: { contents: { json } } }));
}

export type Move = GameEvent & { at: number };

/** A player's latest moves. Event types keep the package that defined them, so both packages are asked. */
export async function playerMoves(sender: string): Promise<Move[]> {
  type Page = { nodes: { timestamp: string; transaction: { digest: string }; contents: { type: { repr: string }; json: unknown } }[] };
  const part = `nodes { timestamp transaction { digest } contents { type { repr } json } }`;
  const d = await gql<{ a: Page; b: Page }>(
    `query($sender: SuiAddress!, $a: String!, $b: String!) {
      a: events(last: 40, filter: { sender: $sender, type: $a }) { ${part} }
      b: events(last: 40, filter: { sender: $sender, type: $b }) { ${part} }
    }`,
    { sender, a: `${TYPES_PACKAGE_ID}::glacier`, b: `${PACKAGE_ID}::glacier` },
  );
  const seen = new Set<string>();
  return [...d.a.nodes, ...d.b.nodes]
    .flatMap((n) => {
      const e = parseEvent({ eventType: n.contents.type.repr, json: n.contents.json, transactionDigest: n.transaction.digest });
      return e ? [{ ...e, at: Date.parse(n.timestamp) }] : [];
    })
    .filter((e) => {
      const k = `${e.digest}:${e.kind}:${'x' in e ? `${e.x},${e.y}` : e.block}`;
      return seen.has(k) ? false : (seen.add(k), true);
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 40);
}

/** When any of these addresses last sent a transaction, in ms. */
export async function lastSeen(addresses: string[]): Promise<number> {
  const parts = addresses.map((a, i) => `t${i}: transactions(last: 1, filter: { sentAddress: "${a}" }) { nodes { effects { timestamp } } }`);
  const d = await gql<Record<string, { nodes: { effects: { timestamp: string } }[] }>>(`{ ${parts.join(' ')} }`);
  return Math.max(0, ...Object.values(d).map((t) => Date.parse(t.nodes[0]?.effects.timestamp ?? '') || 0));
}
