import { createContext, useContext, type ReactNode } from 'react';
import type { IdentityApi } from './types.ts';

const IdentityApiContext = createContext<IdentityApi | null>(null);

export function IdentityApiProvider({ api, children }: { api: IdentityApi; children: ReactNode }) {
  return <IdentityApiContext.Provider value={api}>{children}</IdentityApiContext.Provider>;
}

export function useIdentityApi(): IdentityApi {
  const api = useContext(IdentityApiContext);
  if (!api) {
    throw new Error('useIdentityApi must be used inside <IdentityApiProvider>');
  }
  return api;
}
