import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foreignOrigin } from '../lib/origin.ts';
import { LEASE_MS, SILENT_MS, standbyMayAct } from '../lib/pace.ts';
import { failoverFetch } from '../lib/rpc.ts';
import { pack, unpack } from '../lib/wire.ts';

const URLS = ['https://a.test', 'https://b.test'];
function server(answer: (host: string) => Response) {
  const calls: string[] = [];
  const fetcher = (async (u: string) => {
    calls.push(u);
    return answer(new URL(u).host);
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

test('a failing node hands the same request to the next one, which then stays in use', async () => {
  const s = server((h) => (h === 'a.test' ? new Response('', { status: 503 }) : new Response('ok')));
  const f = failoverFetch(URLS, { fetcher: s.fetcher });
  assert.equal(await (await f('https://a.test/svc/Read')).text(), 'ok');
  await f('https://a.test/svc/Read');
  assert.deepEqual(s.calls, ['https://a.test/svc/Read', 'https://b.test/svc/Read', 'https://b.test/svc/Read']);
});

test('the first node is tried again after a while', async () => {
  let down = true;
  const s = server((h) => (h === 'a.test' && down ? new Response('', { status: 429 }) : new Response(h)));
  const f = failoverFetch(URLS, { fetcher: s.fetcher, stickMs: 0 });
  await f('https://a.test/x');
  down = false;
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await (await f('https://a.test/x')).text(), 'a.test');
});

test('a bad request is not retried, and an outage of every node is an error', async () => {
  const bad = server(() => new Response('', { status: 400 }));
  assert.equal((await failoverFetch(URLS, { fetcher: bad.fetcher })('https://a.test/x')).status, 400);
  assert.equal(bad.calls.length, 1);
  const dead = server(() => new Response('', { status: 500 }));
  await assert.rejects(failoverFetch(URLS, { fetcher: dead.fetcher })('https://a.test/x'), /answered 500/);
});

test('sponsor route: own site and scripts pass, other sites do not', () => {
  const req = (h: Record<string, string>) => new Request('https://thaw.test/api/sponsor', { method: 'POST', headers: { host: 'thaw.test', ...h } });
  assert.equal(foreignOrigin(req({ origin: 'https://thaw.test' })), false);
  assert.equal(foreignOrigin(req({})), false);
  assert.equal(foreignOrigin(req({ origin: 'https://evil.test' })), true);
  assert.equal(foreignOrigin(req({ origin: 'null' })), true);
});

test('standby keeper waits for silence, works its lease, then looks again', () => {
  const now = 1_000_000_000;
  assert.equal(standbyMayAct(0, now - 1000, now), false);
  assert.equal(standbyMayAct(0, now - SILENT_MS, now), true);
  assert.equal(standbyMayAct(now + LEASE_MS, now, now), true);
  assert.equal(standbyMayAct(now, now - 1000, now), false);
});

test('bigints survive the trip through our API', () => {
  assert.deepEqual(unpack(pack([{ won: 2n ** 70n, name: 'x' }])), [{ won: 2n ** 70n, name: 'x' }]);
});
