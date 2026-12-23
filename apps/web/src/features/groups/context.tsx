import { createContext, useContext, type ReactNode } from 'react';
import type { GroupApi } from './types.ts';

const GroupApiContext = createContext<GroupApi | null>(null);

export function GroupApiProvider({ api, children }: { api: GroupApi; children: ReactNode }) {
  return <GroupApiContext.Provider value={api}>{children}</GroupApiContext.Provider>;
}

export function useGroupApi(): GroupApi {
  const api = useContext(GroupApiContext);
  if (!api) {
    throw new Error('useGroupApi must be used inside <GroupApiProvider>');
  }
  return api;
}
