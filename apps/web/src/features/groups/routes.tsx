import { Navigate, useParams, type RouteObject } from 'react-router-dom';
import { GroupDetailsLayout } from './components/GroupDetailsLayout.tsx';
import { AcceptInvitePage } from './pages/AcceptInvitePage.tsx';
import { AdminGroupsPage } from './pages/AdminGroupsPage.tsx';
import { CreateGroupPage } from './pages/CreateGroupPage.tsx';
import { GroupDashboardPage } from './pages/GroupDashboardPage.tsx';
import { WelcomePage } from '../../workspace/WelcomePage.tsx';
import { MembersPage } from './pages/MembersPage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { PhotoGalleryPage } from './pages/PhotoGalleryPage.tsx';
import { GroupChatPage } from '../chat/GroupChatPage.tsx';
import { MediaHistoryPage } from '../chat/MediaHistoryPage.tsx';

// Plug these routes straight into M3's web app shell (M3-SH-01) React Router config.
export const groupRoutes: RouteObject[] = [
  { path: '/groups', element: <WelcomePage /> },
  { path: '/groups/new', element: <CreateGroupPage /> },
  { path: '/groups/:id', element: <GroupChatPage /> },
  { path: '/groups/:id/overview', element: <GroupOverviewRedirect /> },
  {
    path: '/groups/:id/settings',
    element: (
      <GroupDetailsLayout>
        <GroupDashboardPage />
      </GroupDetailsLayout>
    ),
  },
  {
    path: '/groups/:id/members',
    element: (
      <GroupDetailsLayout>
        <MembersPage embedded />
      </GroupDetailsLayout>
    ),
  },
  {
    path: '/groups/:id/photos',
    element: (
      <GroupDetailsLayout>
        <MediaHistoryPage />
      </GroupDetailsLayout>
    ),
  },
  {
    path: '/groups/:id/album',
    element: (
      <GroupDetailsLayout>
        <PhotoGalleryPage embedded />
      </GroupDetailsLayout>
    ),
  },
  { path: '/invites', element: <AcceptInvitePage /> },
  { path: '/invites/:token', element: <AcceptInvitePage /> },
  { path: '/notifications', element: <NotificationsPage /> },
  { path: '/admin/groups', element: <AdminGroupsPage /> },
];

function GroupOverviewRedirect() {
  const { id } = useParams();
  return <Navigate replace to={`/groups/${id}/members`} />;
}
