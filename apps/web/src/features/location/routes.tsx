import type { RouteObject } from 'react-router-dom';
import { GroupDetailsLayout } from '../groups/components/GroupDetailsLayout.tsx';
import { LocationMapPage } from './pages/LocationMapPage.tsx';

export function createLocationRoutes(getCurrentUserId: () => string): RouteObject[] {
  return [
    {
      path: '/groups/:id/location',
      element: (
        <GroupDetailsLayout>
          <LocationMapPage currentUserId={getCurrentUserId()} embedded readOnly />
        </GroupDetailsLayout>
      ),
    },
  ];
}
