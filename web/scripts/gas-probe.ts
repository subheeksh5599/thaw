import { makeClient } from '../lib/thaw.ts';
const c = makeClient();
for (const d of process.argv.slice(2)) {
  const t = await c.core.getTransaction({ digest: d, include: { effects: true } });
  const g = t.$kind === 'Transaction' ? t.Transaction.effects?.gasUsed : null;
  console.log(d.slice(0, 8), JSON.stringify(g));
}
