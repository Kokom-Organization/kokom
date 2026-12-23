import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { BrowserRouter, NavLink, Navigate, useRoutes } from 'react-router-dom';
import {
  createFakeEventApi,
  createHttpEventApi,
  EventApiProvider,
  eventRoutes,
} from './features/events/index.ts';
import {
  createFakeGroupApi,
  createHttpGroupApi,
  decodeJwtUser,
  DUMMY_GROUP_IDS,
  DUMMY_USERS,
  GroupApiProvider,
  groupRoutes,
} from './features/groups/index.ts';
import {
  createFakeIdentityApi,
  createHttpIdentityApi,
  IdentityApiProvider,
  identityRoutes,
} from './features/identity/index.ts';
import {
  createFakeLocationApi,
  createHttpLocationApi,
  createLocationRoutes,
  LocationApiProvider,
} from './features/location/index.ts';
import 'leaflet/dist/leaflet.css';
import './features/groups/groups.css';
import './features/events/events.css';
import './features/identity/identity.css';
import './features/location/location.css';

const API_MODE = import.meta.env.VITE_API_MODE === 'real' ? 'real' : 'fake';
const GATEWAY_URL = import.meta.env.VITE_GATEWAY_URL || 'http://localhost:8080';
const IDENTITY_URL = import.meta.env.VITE_IDENTITY_URL || GATEWAY_URL;
const LOCATION_URL = import.meta.env.VITE_LOCATION_URL || GATEWAY_URL;
const INITIAL_TOKEN = import.meta.env.VITE_ACCESS_TOKEN || '';

function AppRoutes({ currentUserId }: { currentUserId: string }) {
  const locationRoutes = useMemo(() => createLocationRoutes(() => currentUserId), [currentUserId]);
  return useRoutes([
    { path: '/', element: <Navigate to="/groups" replace /> },
    ...identityRoutes,
    ...locationRoutes,
    ...groupRoutes,
    ...eventRoutes,
    { path: '*', element: <Navigate to="/groups" replace /> },
  ]);
}

function PreviewShell() {
  const queryClient = useQueryClient();
  const tokenRef = useRef<string>(INITIAL_TOKEN);
  const [tokenInput, setTokenInput] = useState(INITIAL_TOKEN);
  const [currentUserId, setCurrentUserId] = useState(DUMMY_USERS[0].id);

  const fakeGroupApi = useMemo(() => createFakeGroupApi(), []);
  const fakeIdentityApi = useMemo(
    () => createFakeIdentityApi({ initialUserId: DUMMY_USERS[0].id }),
    [],
  );
  const fakeLocationApi = useMemo(
    () => createFakeLocationApi({ getCurrentUser: () => fakeGroupApi.getCurrentUser() }),
    [fakeGroupApi],
  );
  const identityApi = useMemo(() => {
    if (API_MODE === 'real') {
      return createHttpIdentityApi({
        baseUrl: IDENTITY_URL,
        getAccessToken: () => tokenRef.current || null,
        onTokensChange: ({ accessToken }) => {
          const next = accessToken ?? '';
          tokenRef.current = next;
          setTokenInput(next);
          void queryClient.invalidateQueries();
        },
      });
    }
    return fakeIdentityApi;
  }, [fakeIdentityApi, queryClient]);

  const locationApi = useMemo(() => {
    if (API_MODE === 'real') {
      return createHttpLocationApi({
        baseUrl: LOCATION_URL,
        getAccessToken: () => tokenRef.current || null,
      });
    }
    return fakeLocationApi;
  }, [fakeLocationApi]);

  const activeUserId = API_MODE === 'real' ? (decodeJwtUser(tokenInput)?.id ?? '') : currentUserId;
  const groupApi = useMemo(() => {
    if (API_MODE === 'real') {
      return createHttpGroupApi({
        baseUrl: GATEWAY_URL,
        getAccessToken: () => tokenRef.current || null,
      });
    }
    return fakeGroupApi;
  }, [fakeGroupApi]);

  const eventApi = useMemo(() => {
    if (API_MODE === 'real') {
      return createHttpEventApi({
        baseUrl: GATEWAY_URL,
        getAccessToken: () => tokenRef.current || null,
      });
    }
    return createFakeEventApi({ getCurrentUser: () => fakeGroupApi.getCurrentUser() });
  }, [fakeGroupApi]);

  function handleUserChange(userId: string) {
    fakeGroupApi.setCurrentUser(userId);
    fakeIdentityApi.setCurrentUser(userId);
    setCurrentUserId(userId);
    void queryClient.invalidateQueries();
  }

  function handleTokenSave() {
    tokenRef.current = tokenInput.trim();
    void queryClient.invalidateQueries();
  }

  return (
    <IdentityApiProvider api={identityApi}>
      <LocationApiProvider api={locationApi}>
        <GroupApiProvider api={groupApi}>
          <EventApiProvider api={eventApi}>
            <div className="kg-shell">
              <header className="kg-header">
                <NavLink to="/groups" className="kg-brand">
                  Kokom ({API_MODE === 'real' ? 'Live Gateway' : 'Web Preview'})
                </NavLink>
                <nav className="kg-nav">
                  <NavLink to="/groups">Groups</NavLink>
                  <NavLink to={`/groups/${DUMMY_GROUP_IDS.goaTrip}/events`}>Events</NavLink>
                  <NavLink to={`/groups/${DUMMY_GROUP_IDS.goaTrip}/location`}>Map</NavLink>
                  <NavLink to="/invites/goa-join-2026">Invites</NavLink>
                  <NavLink to="/notifications">Notifications</NavLink>
                  <NavLink to="/profile">Profile</NavLink>
                  <NavLink to="/login">Login</NavLink>
                  <NavLink to="/signup">Signup</NavLink>
                  <NavLink to="/admin/groups">Admin Groups</NavLink>
                  <NavLink to="/admin/users">Admin Users</NavLink>
                  <NavLink to="/admin/rules">Rules</NavLink>
                  <NavLink to="/admin/reports">Reports</NavLink>
                </nav>
                {API_MODE === 'real' ? (
                  <div className="kg-user-switch">
                    <input
                      type="password"
                      placeholder="Paste RS256 Bearer JWT..."
                      value={tokenInput}
                      onChange={(event) => setTokenInput(event.target.value)}
                    />
                    <button
                      type="button"
                      className="kg-btn kg-btn-secondary"
                      onClick={handleTokenSave}
                    >
                      Apply
                    </button>
                  </div>
                ) : (
                  <div className="kg-user-switch">
                    <span>Demo user:</span>
                    <select
                      value={currentUserId}
                      onChange={(event) => handleUserChange(event.target.value)}
                    >
                      {DUMMY_USERS.map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.name} ({user.role})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </header>
              <main className="kg-main">
                <AppRoutes currentUserId={activeUserId} />
              </main>
            </div>
          </EventApiProvider>
        </GroupApiProvider>
      </LocationApiProvider>
    </IdentityApiProvider>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <PreviewShell />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
