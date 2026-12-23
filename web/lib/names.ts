import agents from './agents.json' with { type: 'json' };
import { type GameEvent, fmtTlofi, shortAddr } from './thaw.ts';

export const AGENTS = new Map((agents as { address: string; name: string }[]).map((a) => [a.address, a.name]));

export function who(addr: string, me?: string) {
  if (me && addr === me) return 'You';
  return AGENTS.get(addr) ?? shortAddr(addr);
}

export function ago(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** One line for a feed. Pass an empty name to leave the player out. */
export function line(e: GameEvent, name?: string): string {
  if (e.kind === 'seeded') return `${fmtTlofi(e.amount)} tLOFI frozen into a block`;
  const at = `(${e.x}, ${e.y})`;
  const say = (() => {
    switch (e.kind) {
      case 'struck':
        return `hit ${at}, ${e.hpLeft} HP left`;
      case 'regrown':
        return `packed ${at} with snow`;
      case 'blasted':
        return `set off a charge at ${at}`;
      case 'shattered':
        if (e.outcome === 'refreeze') return `got frozen at ${at}`;
        if (e.payout === 0n) return `broke ${at}, it was empty`;
        return `won ${fmtTlofi(e.payout)} at ${at}${e.outcome === 'fault' ? ' and a charge' : ''}`;
    }
  })();
  return name ? `${name} ${say}` : say.charAt(0).toUpperCase() + say.slice(1);
}
