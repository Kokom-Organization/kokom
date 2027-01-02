import { useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useCallApi } from './context.tsx';

export function useStartCall(
  groupId: string,
  { direct = false, video = false }: { direct?: boolean; video?: boolean } = {},
) {
  const api = useCallApi();
  const navigate = useNavigate();
  const client = useQueryClient();
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const mutation = useMutation({
    mutationFn: () => api.start(groupId, video),
    onSuccess: (call) => {
      void client.invalidateQueries({ queryKey: ['calls', groupId] });
      void client.invalidateQueries({ queryKey: ['workspace-calls', groupId] });
      if (mounted.current)
        navigate(
          `${direct ? '/private' : '/groups'}/${groupId}/calls/${call.callId}?video=${call.videoEnabled ? '1' : '0'}`,
          { state: { autoJoin: true } },
        );
    },
    onSettled: () => {
      pending.current = false;
    },
  });
  return {
    error: mutation.error,
    isPending: mutation.isPending,
    reset: mutation.reset,
    start: () => {
      if (pending.current) return;
      pending.current = true;
      mutation.mutate();
    },
  };
}
