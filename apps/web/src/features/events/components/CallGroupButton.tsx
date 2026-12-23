import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorBanner } from '../../groups/components/ErrorBanner.tsx';
import { useEventApi } from '../context.tsx';
import type { StartCallResponse } from '../types.ts';

export function CallGroupButton({ eventId, disabled }: { eventId: string; disabled?: boolean }) {
  const eventApi = useEventApi();
  const [video, setVideo] = useState(true);
  const [callsEnabled, setCallsEnabled] = useState(eventApi.getRules()['feature.calls']);
  const [activeCall, setActiveCall] = useState<StartCallResponse | null>(() =>
    eventApi.getActiveCall(eventId),
  );

  const callMutation = useMutation({
    mutationFn: () => eventApi.startEventCall(eventId, video),
    onSuccess: (res) => setActiveCall(res),
  });

  function toggleFeatureCalls() {
    const next = !callsEnabled;
    eventApi.setFeatureCalls(next);
    setCallsEnabled(next);
  }

  return (
    <div className="kg-card">
      <div className="kg-row-between">
        <div>
          <h3>Call the group</h3>
          <p className="kg-muted kg-small">
            Starts a LiveKit room via <code>call-service</code> <code>StartGroupCall</code> (dummy
            response in preview).
          </p>
        </div>
        <label className="kg-row kg-small">
          <input type="checkbox" checked={callsEnabled} onChange={toggleFeatureCalls} />
          Simulate <code>feature.calls</code>
        </label>
      </div>

      {!callsEnabled && (
        <div className="kg-alert kg-alert-warn">
          <strong>FEATURE_DISABLED:</strong> Group calls are disabled by admin rule{' '}
          <code>feature.calls</code>.
        </div>
      )}

      <ErrorBanner error={callMutation.error} onDismiss={() => callMutation.reset()} />

      <div className="kg-row kg-mt-sm">
        <label className="kg-row kg-small">
          <input
            type="checkbox"
            checked={video}
            onChange={(event) => setVideo(event.target.checked)}
          />
          Enable video
        </label>
        <button
          type="button"
          className="kg-btn kg-btn-primary"
          disabled={disabled || callMutation.isPending}
          onClick={() => callMutation.mutate()}
        >
          {callMutation.isPending
            ? 'Starting call...'
            : video
              ? 'Call Group (Video)'
              : 'Call Group (Audio)'}
        </button>
      </div>

      {activeCall && (
        <div className="kg-alert kg-alert-success kg-mt-sm">
          <div>
            <strong>Call started!</strong> Room: <code>{activeCall.roomName}</code>
            <div className="kg-muted kg-small">callId: {activeCall.callId}</div>
          </div>
          <span className="kg-badge kg-badge-ok">RINGING</span>
        </div>
      )}
    </div>
  );
}
