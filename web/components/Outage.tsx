'use client';

import { useEffect, useState } from 'react';

/** Shown when Sui has not answered for a while. `lastOk` is the time of the last good read, or 0 before the first one. */
export function Outage({ lastOk }: { lastOk: number }) {
  // A background tab stops polling, so the clock starts again each time the tab comes back.
  const [since, setSince] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 2000);
    const back = () => !document.hidden && setSince(Date.now());
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);
  if (now - Math.max(lastOk, since) < 15_000) return null;
  return (
    <p className="outage" role="status">
      {lastOk ? 'Sui stopped answering, so this board may be out of date. Trying again…' : "Can't reach Sui right now. Trying again…"}
    </p>
  );
}
