import type { RouteObject } from 'react-router-dom';
import { LocationMapPage } from './pages/LocationMapPage.tsx';

export function createLocationRoutes(getCurrentUserId: () => string): RouteObject[] {
  return [
    {
      path: '/groups/:id/location',
      element: <LocationMapPage currentUserId={getCurrentUserId()} />,
    },
  ];
}
