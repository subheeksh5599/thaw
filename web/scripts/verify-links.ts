// Re-read every contract and transaction linked in the README from Sui. Fails if one is missing or did not succeed.
// Run: npm run verify
import { readFileSync } from 'node:fs';
import { GRAPHQL_URL } from '../lib/deployment.ts';

const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const links = [...new Set([...readme.matchAll(/suiscan\.xyz\/testnet\/((?:tx|object)\/\w+)/g)].map((m) => m[1]))];

async function gql(query: string, id: string) {
  const r = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { id } }),
    signal: AbortSignal.timeout(20_000),
  });
  return ((await r.json()) as { data?: Record<string, any> }).data; // eslint-disable-line @typescript-eslint/no-explicit-any
}

let bad = 0;
for (const link of links) {
  const [kind, id] = link.split('/');
  let line: string | null = null;
  if (kind === 'tx') {
    const t = (await gql('query($id: String!) { transaction(digest: $id) { sender { address } gasInput { gasSponsor { address } } effects { status timestamp } } }', id))?.transaction;
    const payer = t?.gasInput?.gasSponsor?.address;
    if (t?.effects.status === 'SUCCESS') line = `${t.effects.timestamp.slice(0, 19)}  ${payer && payer !== t.sender.address ? 'gas paid by sponsor' : ''}`;
  } else {
    const o = (await gql('query($id: SuiAddress!) { object(address: $id) { version } }', id))?.object;
    if (o) line = `version ${o.version}`;
  }
  if (!line) bad++;
  console.log(`${line ? 'ok  ' : 'FAIL'} ${kind.padEnd(6)} ${id.slice(0, 12)}…  ${line ?? 'missing or not successful'}`);
}
console.log(`${links.length - bad}/${links.length} verified on Sui testnet`);
if (bad || !links.length) process.exit(1);
