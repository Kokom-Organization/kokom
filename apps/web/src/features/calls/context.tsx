import { createContext, useContext } from 'react';
import type { CallApi } from './types.ts';
const Context = createContext<CallApi | null>(null);
export const CallApiProvider = Context.Provider;
export function useCallApi() {
  const api = useContext(Context);
  if (!api) throw new Error('Call API is unavailable');
  return api;
}
