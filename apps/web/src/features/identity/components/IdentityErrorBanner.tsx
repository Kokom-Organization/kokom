import { IdentityApiError } from '../types.ts';

export function IdentityErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  if (error instanceof IdentityApiError) {
    return (
      <div className="ki-error" role="alert">
        <strong>{error.code}</strong> ({error.status}): {error.message}
      </div>
    );
  }
  const message = error instanceof Error ? error.message : 'Something went wrong';
  return (
    <div className="ki-error" role="alert">
      {message}
    </div>
  );
}
