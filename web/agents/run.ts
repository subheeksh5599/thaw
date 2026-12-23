// Run the AI miners for a few minutes from a laptop, all three at once. In production agents/keeper.ts runs them.
// Run: node --env-file=.env.local agents/run.ts [minutes]
import { EventStream, readGlacier } from '../lib/thaw.ts';
import { client, loadCrew, turn } from './crew.ts';

const stopAt = Date.now() + Number(process.argv[2] ?? 30) * 60_000;
const crew = loadCrew();
console.log('crew', crew.map((c) => `${c.name} ${c.addr}`).join('\n     '));
const stream = new EventStream(client);
const crewAddrs = new Set(crew.map((c) => c.addr));
while (Date.now() < stopAt) {
  const [state, events] = await Promise.all([readGlacier(client), stream.poll().catch(() => [])]);
  const rivals = [...new Set(events.slice(0, 15).map((e) => ('by' in e ? e.by : '')).filter((a) => a && !crewAddrs.has(a)))].map((a) => a.slice(0, 8));
  // agents act concurrently: they touch different blocks, so their transactions run in parallel on Sui
  await Promise.all(crew.map((a) => turn(a, state, rivals).catch((e) => console.log(a.name, (e as Error).message.slice(0, 100)))));
  await new Promise((r) => setTimeout(r, 2500 + Math.random() * 2500));
}
