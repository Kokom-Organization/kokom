import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useMemo, useState, useSyncExternalStore } from 'react';
import {
  BrowserRouter,
  NavLink,
  Navigate,
  useLocation,
  useParams,
  useRoutes,
} from 'react-router-dom';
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
import { ExpenseApiProvider } from './features/expenses/context.tsx';
import { createHttpExpenseApi } from './features/expenses/http-api.ts';
import { createFakeExpenseApi } from './features/expenses/fake-api.ts';
import { CallApiProvider } from './features/calls/context.tsx';
import { createHttpCallApi } from './features/calls/http-api.ts';
import { createFakeCallApi } from './features/calls/fake-api.ts';
import { CallsPage } from './features/calls/CallsPage.tsx';
import { IncomingCallBanner } from './features/calls/IncomingCallBanner.tsx';
import { AppHeader } from './ui/Navigation.tsx';
import { Workspace } from './workspace/Workspace.tsx';
import { WorkspaceProvider } from './workspace/context.tsx';
import { ToolsPage } from './workspace/ToolsPage.tsx';
import { LoadingState } from './workspace/components.tsx';
import { createSecureApi, SecureContext } from './features/secure/api.tsx';
import { createBrowserSession } from './session.ts';
import { serviceUrl } from './service-url.ts';
import { ChatContext, createFakeChatApi, createHttpChatApi } from './features/chat/api.tsx';
import type { IdentityApi } from './features/identity/types.ts';
import 'leaflet/dist/leaflet.css';
import './features/groups/groups.css';
import './features/events/events.css';
import './features/identity/identity.css';
import './features/location/location.css';
import './m3.css';
import './theme.css';
import './features/chat/chat.css';
import './features/calls/calls.css';
import './features/calls/incoming.css';
import './features/groups/group-space.css';
import './features/chat/attachments.css';
import './workspace/workspace.css';
import './features/secure/secure.css';
import { GroupDetailsLayout } from './features/groups/components/GroupDetailsLayout.tsx';

const REAL = import.meta.env.VITE_API_MODE !== 'fake';
const GATEWAY = serviceUrl(
  import.meta.env.VITE_GATEWAY_URL,
  import.meta.env.PROD ? window.location.origin : 'http://localhost:8080',
  import.meta.env.PROD,
);
const IDENTITY = serviceUrl(import.meta.env.VITE_IDENTITY_URL, GATEWAY, import.meta.env.PROD);
const LOCATION = serviceUrl(import.meta.env.VITE_LOCATION_URL, GATEWAY, import.meta.env.PROD);
const session = createBrowserSession(IDENTITY, window);
const ExpensesPage = lazy(() =>
  import('./features/expenses/ExpensesPage.tsx').then((m) => ({ default: m.ExpensesPage })),
);
const CallRoomPage = lazy(() =>
  import('./features/calls/CallRoomPage.tsx').then((m) => ({ default: m.CallRoomPage })),
);
const SecureChatPage = lazy(() =>
  import('./features/secure/SecureChatPage.tsx').then((m) => ({ default: m.SecureChatPage })),
);
const PrivateChatsPage = lazy(() =>
  import('./features/secure/PrivateChatsPage.tsx').then((m) => ({ default: m.PrivateChatsPage })),
);
function ExpenseRoute() {
  const { id } = useParams();
  return (
    <GroupDetailsLayout financialFallback>
      <ExpensesPage key={id} embedded />
    </GroupDetailsLayout>
  );
}
function RoomRoute() {
  const { callId } = useParams();
  return <CallRoomPage key={callId} />;
}

function AppRoutes({ userId, admin }: { userId: string; admin: boolean }) {
  const location = useLocation();
  const routes = [
    ...identityRoutes,
    ...groupRoutes,
    ...eventRoutes,
    ...createLocationRoutes(() => userId),
    { path: '/groups/:id/expenses', element: <ExpenseRoute /> },
    { path: '/groups/:id/calls', element: <CallsPage /> },
    { path: '/groups/:id/calls/:callId', element: <RoomRoute /> },
    { path: '/groups/:id/secure', element: <SecureChatPage /> },
    { path: '/secure/:room', element: <SecureChatPage /> },
    { path: '/private', element: <PrivateChatsPage /> },
    { path: '/private/:id/calls', element: <CallsPage /> },
    { path: '/private/:id/calls/:callId', element: <RoomRoute /> },
    { path: '/people', element: <Navigate to="/groups" replace /> },
    ...['/calls', '/media', '/expenses', '/events', '/locations'].map((path) => ({
      path,
      element: <ToolsPage key={path} />,
    })),
  ];
  return useRoutes([
    { path: '/', element: <Navigate to={userId ? '/groups' : '/login'} replace /> },
    ...routes.map((route) => ({
      ...route,
      element: ['/login', '/signup'].includes(route.path ?? '') ? (
        route.element
      ) : !userId ? (
        <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />
      ) : route.path?.startsWith('/admin') && !admin ? (
        <section className="kg-page">
          <h1>Administrator access required</h1>
          <NavLink to="/groups">Return to your groups</NavLink>
        </section>
      ) : (
        route.element
      ),
    })),
    {
      path: '*',
      element: (
        <section className="kg-page">
          <h1>Page not found</h1>
          <NavLink to="/groups">Go to groups</NavLink>
        </section>
      ),
    },
  ]);
}

function Shell() {
  const tokens = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [demoUser, setDemoUser] = useState<string | null>(DUMMY_USERS[0].id);
  const fakeGroups = useMemo(() => createFakeGroupApi(), []);
  const fakeIdentity = useMemo(
    () => createFakeIdentityApi({ initialUserId: DUMMY_USERS[0].id }),
    [],
  );
  const options = useMemo(
    () => ({
      baseUrl: GATEWAY,
      getAccessToken: () => session.getSnapshot().accessToken,
      fetchImpl: session.fetch,
    }),
    [],
  );
  const identity = useMemo<IdentityApi>(
    () =>
      REAL
        ? (() => {
            const http = createHttpIdentityApi({
              ...options,
              baseUrl: IDENTITY,
              onTokensChange: session.set,
              getRefreshToken: () => session.getSnapshot().refreshToken,
            });
            const stopSecureSession = async () => {
              const uid = decodeJwtUser(session.getSnapshot().accessToken)?.id;
              if (!uid) return;
              await import('./features/secure/outbox.ts')
                .then((m) => m.stopBackground(uid))
                .catch(() => {});
              await createSecureApi(options)
                .revoke()
                .catch(() => {});
            };
            return {
              ...http,
              async login(input: Parameters<IdentityApi['login']>[0]) {
                await stopSecureSession();
                return http.login(input);
              },
              async logout() {
                await stopSecureSession();
                return http.logout();
              },
            };
          })()
        : {
            ...fakeIdentity,
            async login(input) {
              const result = await fakeIdentity.login(input);
              fakeGroups.setCurrentUser(result.user.id);
              setDemoUser(result.user.id);
              return result;
            },
            async logout() {
              await fakeIdentity.logout();
              setDemoUser(null);
            },
          },
    [fakeIdentity, fakeGroups, options],
  );
  const groups = useMemo(
    () =>
      REAL
        ? createHttpGroupApi({
            ...options,
            getCurrentUserName: () => {
              const profile = identity.getCurrentUser();
              return profile?.name && profile.name !== profile.id ? profile.name : null;
            },
          })
        : fakeGroups,
    [options, fakeGroups, identity],
  );
  const events = useMemo(
    () =>
      REAL
        ? createHttpEventApi(options)
        : createFakeEventApi({ getCurrentUser: () => fakeGroups.getCurrentUser() }),
    [options, fakeGroups],
  );
  const locations = useMemo(
    () =>
      REAL
        ? createHttpLocationApi({ ...options, baseUrl: LOCATION })
        : createFakeLocationApi({ getCurrentUser: () => fakeGroups.getCurrentUser() }),
    [options, fakeGroups],
  );
  const expenses = useMemo(
    () => (REAL ? createHttpExpenseApi(options) : createFakeExpenseApi(fakeGroups)),
    [options, fakeGroups],
  );
  const calls = useMemo(
    () => (REAL ? createHttpCallApi(options) : createFakeCallApi(fakeGroups)),
    [options, fakeGroups],
  );
  const chat = useMemo(
    () =>
      REAL
        ? createHttpChatApi(options)
        : createFakeChatApi(fakeGroups, async (kind, id, groupId) => {
            if (kind === 'EXPENSE') {
              const expense = await expenses.get(id);
              if (expense.groupId !== groupId) throw new Error('Expense not found in this group.');
              return { id, title: expense.description, totalCents: expense.totalCents };
            }
            const event = await events.getEvent(id);
            if (event.groupId !== groupId) throw new Error('Event not found in this group.');
            return { id, title: event.title, startsAt: event.startsAt };
          }),
    [options, fakeGroups, expenses, events],
  );
  const secure = useMemo(() => createSecureApi(options), [options]);
  const userId = REAL ? (decodeJwtUser(tokens.accessToken)?.id ?? '') : (demoUser ?? '');
  const admin = REAL
    ? decodeJwtUser(tokens.accessToken)?.role === 'ADMIN'
    : fakeIdentity.getCurrentUser()?.role === 'ADMIN';
  const client = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 10000, retry: false, refetchOnWindowFocus: false },
          mutations: { retry: false },
        },
      }),
    [userId],
  );
  return (
    <QueryClientProvider client={client}>
      <IdentityApiProvider api={identity}>
        <LocationApiProvider api={locations}>
          <GroupApiProvider api={groups}>
            <EventApiProvider api={events}>
              <ExpenseApiProvider value={expenses}>
                <CallApiProvider value={calls}>
                  <ChatContext.Provider value={chat}>
                    <SecureContext.Provider value={secure}>
                      {userId ? (
                        <WorkspaceProvider userId={userId} key={userId}>
                          <Workspace admin={Boolean(admin)}>
                            <IncomingCallBanner />
                            <Suspense fallback={<LoadingState label="Loading page…" />}>
                              <AppRoutes userId={userId} admin={Boolean(admin)} />
                            </Suspense>
                          </Workspace>
                        </WorkspaceProvider>
                      ) : (
                        <div className="kg-shell ws-auth-shell">
                          <AppHeader signedIn={false} admin={false} />
                          <main className="kg-main">
                            <Suspense fallback={<LoadingState label="Loading page…" />}>
                              <AppRoutes userId={userId} admin={false} />
                            </Suspense>
                          </main>
                        </div>
                      )}
                    </SecureContext.Provider>
                  </ChatContext.Provider>
                </CallApiProvider>
              </ExpenseApiProvider>
            </EventApiProvider>
          </GroupApiProvider>
        </LocationApiProvider>
      </IdentityApiProvider>
    </QueryClientProvider>
  );
}
export function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  );
}
