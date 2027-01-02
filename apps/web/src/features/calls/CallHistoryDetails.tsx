import { useEffect, useState } from 'react';
import type { Call } from './types.ts';
import { callSummary } from './summary.ts';

export function CallHistoryDetails({ call }: { call: Call }) {
  const [now, setNow] = useState(Date.now);
  const active = Boolean(call.startedAt && !call.endedAt && call.status !== 'ENDED');
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [active]);
  const summary = callSummary(call, now);
  return (
    <dl className="ws-call-details">
      <div>
        <dt>Joined</dt>
        <dd>
          {summary.joined} {summary.joined === 1 ? 'person' : 'people'}
        </dd>
      </div>
      <div>
        <dt>Started</dt>
        <dd>{summary.started}</dd>
      </div>
      <div>
        <dt>Duration</dt>
        <dd>
          {summary.duration}
          {summary.ongoing ? ' · ongoing' : ''}
        </dd>
      </div>
    </dl>
  );
}
