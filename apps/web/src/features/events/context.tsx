import { createContext, useContext, type ReactNode } from 'react';
import type { EventApi } from './types.ts';

const EventApiContext = createContext<EventApi | null>(null);

export function EventApiProvider({ api, children }: { api: EventApi; children: ReactNode }) {
  return <EventApiContext.Provider value={api}>{children}</EventApiContext.Provider>;
}

export function useEventApi(): EventApi {
  const api = useContext(EventApiContext);
  if (!api) {
    throw new Error('useEventApi must be used inside <EventApiProvider>');
  }
  return api;
}
