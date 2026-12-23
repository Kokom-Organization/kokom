import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { BrowserRouter, NavLink, Navigate, useRoutes } from 'react-router-dom';
import { createFakeEventApi, EventApiProvider, eventRoutes } from './features/events/index.ts';
import {
  createFakeGroupApi,
  DUMMY_GROUP_IDS,
  DUMMY_USERS,
  GroupApiProvider,
  groupRoutes,
} from './features/groups/index.ts';
import './features/groups/groups.css';
import './features/events/events.css';

function AppRoutes() {
  return useRoutes([
    { path: '/', element: <Navigate to="/groups" replace /> },
    ...groupRoutes,
    ...eventRoutes,
    { path: '*', element: <Navigate to="/groups" replace /> },
  ]);
}

function PreviewShell() {
  const queryClient = useQueryClient();
  const groupApi = useMemo(() => createFakeGroupApi(), []);
  const eventApi = useMemo(
    () => createFakeEventApi({ getCurrentUser: () => groupApi.getCurrentUser() }),
    [groupApi],
  );
  const [currentUserId, setCurrentUserId] = useState(DUMMY_USERS[0].id);

  function handleUserChange(userId: string) {
    groupApi.setCurrentUser(userId);
    setCurrentUserId(userId);
    void queryClient.invalidateQueries();
  }

  return (
    <GroupApiProvider api={groupApi}>
      <EventApiProvider api={eventApi}>
        <div className="kg-shell">
          <header className="kg-header">
            <NavLink to="/groups" className="kg-brand">
              Kokom (M2 Web Preview)
            </NavLink>
            <nav className="kg-nav">
              <NavLink to="/groups">Groups</NavLink>
              <NavLink to={`/groups/${DUMMY_GROUP_IDS.goaTrip}/events`}>Events</NavLink>
              <NavLink to="/invites/goa-join-2026">Invites</NavLink>
              <NavLink to="/notifications">Notifications</NavLink>
              <NavLink to="/admin/groups">Admin Groups</NavLink>
            </nav>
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
          </header>
          <main className="kg-main">
            <AppRoutes />
          </main>
        </div>
      </EventApiProvider>
    </GroupApiProvider>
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
