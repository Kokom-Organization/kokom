import { useInfiniteQuery } from '@tanstack/react-query';
import { useGroupApi } from '../features/groups/context.tsx';

export function useWorkspaceGroups() {
  const api = useGroupApi();
  const user = api.getCurrentUser();
  const query = useInfiniteQuery({
    queryKey: ['groups', user.id],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.listMyGroups(pageParam, 50),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 15000,
  });
  return { ...query, groups: query.data?.pages.flatMap((page) => page.items) ?? [] };
}
