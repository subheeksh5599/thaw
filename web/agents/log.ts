// One JSON object per line, so journald, jq or a log service can filter by event. Alerts go to ALERT_URL as plain
// text (an ntfy.sh topic works as is), at most once per kind every ALERT_EVERY_MS.
const ALERT_EVERY_MS = 6 * 60 * 60_000;
const sent = new Map<string, number>();

export function log(event: string, fields: Record<string, unknown> = {}, level: 'info' | 'warn' | 'error' = 'info') {
  console.log(JSON.stringify({ t: new Date().toISOString(), level, event, ...fields }, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

export async function alert(kind: string, text: string, now = Date.now()) {
  log('alert', { kind, text }, 'error');
  const url = process.env.ALERT_URL;
  if (!url || now - (sent.get(kind) ?? -Infinity) < ALERT_EVERY_MS) return;
  sent.set(kind, now);
  try {
    const r = await fetch(url, { method: 'POST', headers: { title: 'THAW keeper', tags: 'warning' }, body: text, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`alert service answered ${r.status}`);
  } catch (e) {
    sent.delete(kind);
    log('alert_not_delivered', { kind, error: (e as Error).message }, 'error');
  }
}

/** The problem is over: say so once, and let the next one alert at once. */
export async function clearAlert(kind: string, text: string) {
  if (!sent.delete(kind)) return;
  log('alert_cleared', { kind });
  const url = process.env.ALERT_URL;
  if (url) await fetch(url, { method: 'POST', headers: { title: 'THAW keeper', tags: 'white_check_mark' }, body: text, signal: AbortSignal.timeout(10_000) }).catch(() => {});
}
