// One fetch for all fullnode traffic: if the current server fails, the same request goes to the next one.
// Repeating a request is safe. Reads have no effect, and a signed transaction can only run once.
type Fetch = typeof fetch;

/** `urls[0]` is the base URL the client was built with. After a failover, the server that worked is used for `stickMs`. */
export function failoverFetch(urls: string[], { fetcher, timeoutMs = 10_000, stickMs = 60_000 }: { fetcher?: Fetch; timeoutMs?: number; stickMs?: number } = {}): Fetch {
  let current = 0;
  let since = 0;
  return async (input, init) => {
    if (current !== 0 && Date.now() - since > stickMs) current = 0;
    const url = String(input instanceof Request ? input.url : input);
    const path = url.slice(urls[0].length);
    let last: unknown;
    for (let i = 0; i < urls.length; i++) {
      const k = (current + i) % urls.length;
      const timeout = AbortSignal.timeout(timeoutMs);
      try {
        const res = await (fetcher ?? fetch)(urls[k] + path, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
        // 4xx is about the request, except for "too many requests"
        if (res.status >= 500 || res.status === 429) throw new Error(`${new URL(urls[k]).host} answered ${res.status}`);
        if (k !== current) {
          current = k;
          since = Date.now();
        }
        return res;
      } catch (e) {
        if (init?.signal?.aborted) throw e;
        last = e;
      }
    }
    throw last;
  };
}
