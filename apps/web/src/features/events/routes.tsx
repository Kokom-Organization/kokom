import type { RouteObject } from 'react-router-dom';
import { CreateEventPage } from './pages/CreateEventPage.tsx';
import { EventDetailPage } from './pages/EventDetailPage.tsx';
import { EventListPage } from './pages/EventListPage.tsx';

// Plug these routes straight into M3's web app shell (M3-SH-01) React Router config.
export const eventRoutes: RouteObject[] = [
  { path: '/groups/:id/events', element: <EventListPage /> },
  { path: '/groups/:id/events/new', element: <CreateEventPage /> },
  { path: '/events/:id', element: <EventDetailPage /> },
];
