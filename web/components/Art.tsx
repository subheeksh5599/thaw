// THAW's drawn marks. The yeti, logo and wordmark come from scripts/art/draw.py.
import art from './art.json';

const inner = (html: string) => ({ __html: html });

/** tLOFI coin. */
export function Coin({ size = 16 }: { size?: number }) {
  return (
    <svg className="coin" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <CoinArt />
    </svg>
  );
}

/** Coin drawn around (12, 12) with radius 10, for use inside other SVGs. */
export function CoinArt() {
  return (
    <>
      <circle cx="12" cy="12" r="10" fill="#ffc93c" stroke="#10243a" strokeWidth="2.4" />
      <path d="M5.6 15.4A7.2 7.2 0 0 0 18.8 14" fill="none" stroke="#e59a1c" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M12 6.4 15.2 11 12 17 8.8 11Z" fill="#fff3c4" stroke="#10243a" strokeWidth="1.5" strokeLinejoin="round" />
    </>
  );
}

/** Logo mark. Uses the simplified drawing at small sizes. */
export function Mark({ size = 36 }: { size?: number }) {
  return <svg width={size} height={size} viewBox={art.markBox} aria-hidden="true" dangerouslySetInnerHTML={inner(size < 72 ? art.markSmall : art.mark)} />;
}

export function Wordmark({ height = 30 }: { height?: number }) {
  const [, , w, h] = art.wordBox.split(' ').map(Number);
  return <svg className="word" width={(height * w) / h} height={height} viewBox={art.wordBox} role="img" aria-label="THAW" dangerouslySetInnerHTML={inner(art.word)} />;
}

export function Logo({ size = 40 }: { size?: number }) {
  return (
    <span className="logo">
      <Mark size={size} />
      <Wordmark height={size * 0.78} />
    </span>
  );
}

export const MINER_RATIO = (() => {
  const [, , w, h] = art.minerBox.split(' ').map(Number);
  return w / h;
})();

const HATS = { gold: ['#ffc93c', '#e59a1c'], ice: ['#7fd6f5', '#3b9fd1'], ember: ['#ff8552', '#d4552a'], mint: ['#7ddba3', '#3ea56d'] } as const;
export type Hat = keyof typeof HATS;

/** The miner yeti. Give each instance on a page its own id: the drawing uses clip paths. */
export function Miner({ id, hat = 'gold', className, ...rest }: { id: string; hat?: Hat; className?: string } & React.SVGProps<SVGSVGElement>) {
  const body = art.miner
    .replace(/id="c(\d+)"/g, `id="${id}-$1"`)
    .replace(/url\(#c(\d+)\)/g, `url(#${id}-$1)`)
    .replaceAll(HATS.gold[0], HATS[hat][0])
    .replaceAll(HATS.gold[1], HATS[hat][1]);
  return <svg viewBox={art.minerBox} className={`miner ${className ?? ''}`} aria-hidden="true" {...rest} dangerouslySetInnerHTML={inner(body)} />;
}

export function Pick(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox={art.pickBox}
      aria-hidden="true"
      {...props}
      dangerouslySetInnerHTML={inner(art.pick.replace(/id="c(\d+)"/g, 'id="pk-$1"').replace(/url\(#c(\d+)\)/g, 'url(#pk-$1)'))}
    />
  );
}

export const AGENT_HAT: Record<string, Hat> = { Frostbyte: 'ice', 'Avalanche Andy': 'ember', Permafrost: 'mint' };

/** Round token for a player: helmet colour for the crew, a stable colour from the address for everyone else. */
export function tokenColor(addr: string, name?: string) {
  if (name && AGENT_HAT[name]) return HATS[AGENT_HAT[name]][0];
  let h = 0;
  for (let i = 2; i < addr.length; i++) h = (h * 31 + addr.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 62% 74%)`;
}

export function Token({ addr, name, size = 28 }: { addr: string; name?: string; size?: number }) {
  return (
    <span className="token" style={{ width: size, height: size, background: tokenColor(addr, name) }} aria-hidden="true">
      {(name ?? addr.slice(2)).charAt(0).toUpperCase()}
    </span>
  );
}
