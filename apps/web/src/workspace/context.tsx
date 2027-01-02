import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  parsePreferences,
  updatePreference,
  type GroupPreference,
  type Preferences,
} from './preferences.ts';

type WorkspaceState = {
  preferences: Preferences;
  change: (id: string, patch: GroupPreference) => void;
  storageError: boolean;
};
const Context = createContext<WorkspaceState | null>(null);
export function WorkspaceProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const key = `kokom.workspace.${userId}`;
  const [preferences, setPreferences] = useState<Preferences>(() => {
    try {
      return parsePreferences(localStorage.getItem(key));
    } catch {
      return {};
    }
  });
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setPreferences(parsePreferences(event.newValue));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);
  const change = useCallback(
    (id: string, patch: GroupPreference) => {
      setPreferences((old) => {
        const next = updatePreference(old, id, patch);
        try {
          localStorage.setItem(key, JSON.stringify(next));
          setStorageError(false);
        } catch {
          setStorageError(true);
        }
        return next;
      });
    },
    [key],
  );
  return (
    <Context.Provider value={{ preferences, change, storageError }}>{children}</Context.Provider>
  );
}
export function useWorkspace() {
  const value = useContext(Context);
  if (!value) throw new Error('Workspace provider required');
  return value;
}
