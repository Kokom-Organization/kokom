import { GroupApiError } from '../types.ts';

export function ErrorBanner({ error, onDismiss }: { error: unknown; onDismiss?: () => void }) {
  if (!error) return null;
  if (error instanceof GroupApiError) {
    return (
      <div className="kg-alert kg-alert-error" role="alert">
        <div>
          <strong>{error.code}</strong>: {error.message}
          <div className="kg-muted kg-small">requestId: {error.requestId}</div>
        </div>
        {onDismiss && (
          <button type="button" className="kg-btn kg-btn-ghost" onClick={onDismiss}>
            Dismiss
          </button>
        )}
      </div>
    );
  }
  const message = error instanceof Error ? error.message : 'Something went wrong';
  return (
    <div className="kg-alert kg-alert-error" role="alert">
      <span>{message}</span>
      {onDismiss && (
        <button type="button" className="kg-btn kg-btn-ghost" onClick={onDismiss}>
          Dismiss
        </button>
      )}
    </div>
  );
}
