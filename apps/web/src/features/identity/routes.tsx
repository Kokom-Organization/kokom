import type { RouteObject } from 'react-router-dom';
import { AdminReportsPage } from './pages/AdminReportsPage.tsx';
import { AdminRulesPage } from './pages/AdminRulesPage.tsx';
import { AdminUsersPage } from './pages/AdminUsersPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { SignupPage } from './pages/SignupPage.tsx';

export const identityRoutes: RouteObject[] = [
  { path: '/signup', element: <SignupPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/profile', element: <ProfilePage /> },
  { path: '/admin/users', element: <AdminUsersPage /> },
  { path: '/admin/rules', element: <AdminRulesPage /> },
  { path: '/admin/reports', element: <AdminReportsPage /> },
];
