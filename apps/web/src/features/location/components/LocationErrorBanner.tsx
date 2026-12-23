import { LocationApiError } from '../types.ts';

export function LocationErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  if (error instanceof LocationApiError) {
    return (
      <div className="kl-error" role="alert">
        <strong>{error.code}</strong> ({error.status}): {error.message}
      </div>
    );
  }
  const message = error instanceof Error ? error.message : 'Something went wrong';
  return (
    <div className="kl-error" role="alert">
      {message}
    </div>
  );
}
