import { createContext, useContext, type ReactNode } from 'react';
import type { LocationApi } from './types.ts';

const LocationApiContext = createContext<LocationApi | null>(null);

export function LocationApiProvider({ api, children }: { api: LocationApi; children: ReactNode }) {
  return <LocationApiContext.Provider value={api}>{children}</LocationApiContext.Provider>;
}

export function useLocationApi(): LocationApi {
  const api = useContext(LocationApiContext);
  if (!api) {
    throw new Error('useLocationApi must be used inside <LocationApiProvider>');
  }
  return api;
}
