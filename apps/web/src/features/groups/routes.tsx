import type { RouteObject } from 'react-router-dom';
import { AcceptInvitePage } from './pages/AcceptInvitePage.tsx';
import { AdminGroupsPage } from './pages/AdminGroupsPage.tsx';
import { CreateGroupPage } from './pages/CreateGroupPage.tsx';
import { GroupDashboardPage } from './pages/GroupDashboardPage.tsx';
import { GroupListPage } from './pages/GroupListPage.tsx';
import { MembersPage } from './pages/MembersPage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { PhotoGalleryPage } from './pages/PhotoGalleryPage.tsx';
import { GroupChatPage } from '../chat/GroupChatPage.tsx';

// Plug these routes straight into M3's web app shell (M3-SH-01) React Router config.
export const groupRoutes: RouteObject[] = [
  { path: '/groups', element: <GroupListPage /> },
  { path: '/groups/new', element: <CreateGroupPage /> },
  { path: '/groups/:id', element: <GroupChatPage /> },
  { path: '/groups/:id/overview', element: <GroupDashboardPage /> },
  { path: '/groups/:id/members', element: <MembersPage /> },
  { path: '/groups/:id/photos', element: <PhotoGalleryPage /> },
  { path: '/invites', element: <AcceptInvitePage /> },
  { path: '/invites/:token', element: <AcceptInvitePage /> },
  { path: '/notifications', element: <NotificationsPage /> },
  { path: '/admin/groups', element: <AdminGroupsPage /> },
];
