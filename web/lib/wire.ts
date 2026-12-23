// JSON with bigints, for our own API routes.
export const pack = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? { $big: x.toString() } : x));
export const unpack = <T,>(text: string): T =>
  JSON.parse(text, (_, x) => (x && typeof x === 'object' && typeof x.$big === 'string' ? BigInt(x.$big) : x)) as T;

export async function getApi<T>(path: string): Promise<T> {
  const r = await fetch(path, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${path} answered ${r.status}`);
  return unpack<T>(await r.text());
}

/** One answer per path is shared by every visitor for `fresh` seconds, and an old one is served while it refreshes or if Sui is down. */
export function cached(v: unknown, fresh: number) {
  return new Response(pack(v), {
    headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=0, s-maxage=${fresh}, stale-while-revalidate=60, stale-if-error=600` },
  });
}
