/** Browsers always send Origin on a POST. Refuse other sites; scripts and agents send none and are only rate limited. */
export function foreignOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return req.headers.get('sec-fetch-site') === 'cross-site';
  try {
    return new URL(origin).host !== req.headers.get('host');
  } catch {
    return true;
  }
}
