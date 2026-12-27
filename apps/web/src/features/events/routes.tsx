import { Navigate, useParams, type RouteObject } from 'react-router-dom';
import { GroupDetailsLayout } from '../groups/components/GroupDetailsLayout.tsx';
import { EventDetailPage } from './pages/EventDetailPage.tsx';
import { EventListPage } from './pages/EventListPage.tsx';

// Plug these routes straight into M3's web app shell (M3-SH-01) React Router config.
export const eventRoutes: RouteObject[] = [
  {
    path: '/groups/:id/events',
    element: (
      <GroupDetailsLayout>
        <EventListPage embedded />
      </GroupDetailsLayout>
    ),
  },
  { path: '/groups/:id/events/new', element: <CreateInChat /> },
  { path: '/events/:id', element: <EventDetailPage /> },
];
function CreateInChat() {
  const { id } = useParams();
  return <Navigate replace to={`/groups/${id}?attach=event`} />;
}
