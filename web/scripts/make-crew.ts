// Create keys for the AI miners and publish their addresses to lib/agents.json. Existing keys are kept.
// Run: node scripts/make-crew.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { CREW } from '../agents/crew.ts';

const file = process.env.THAW_CREW_KEYS ?? '../keys/crew.json';
const keys: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
for (const c of CREW) keys[c.name] ??= new Ed25519Keypair().getSecretKey();
mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
writeFileSync(file, JSON.stringify(keys, null, 2), { mode: 0o600 });
const list = CREW.map((c) => ({ name: c.name, address: Ed25519Keypair.fromSecretKey(keys[c.name]).toSuiAddress() }));
writeFileSync(new URL('../lib/agents.json', import.meta.url), JSON.stringify(list, null, 2) + '\n');
console.log(list);
