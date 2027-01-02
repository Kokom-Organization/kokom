import { useEffect, useMemo } from 'react';

export function useMessageReceipts({
  roomId,
  userId,
  messages,
  onDelivered,
  onRead,
}: {
  roomId: string;
  userId: string;
  messages: Array<{ id: string; senderId: string; ready?: boolean }>;
  onDelivered?: (ids: string[]) => Promise<unknown>;
  onRead: (ids: string[]) => Promise<unknown>;
}) {
  const state = useMemo(
    () => ({
      delivered: new Set<string>(),
      read: new Set<string>(),
      delivering: new Set<string>(),
      reading: new Set<string>(),
    }),
    [roomId, userId],
  );
  useEffect(() => {
    if (!onDelivered) return;
    const ids = messages
      .filter(
        (m) => m.senderId !== userId && !state.delivered.has(m.id) && !state.delivering.has(m.id),
      )
      .map((m) => m.id);
    for (let offset = 0; offset < ids.length; offset += 100) {
      const batch = ids.slice(offset, offset + 100);
      batch.forEach((id) => state.delivering.add(id));
      void onDelivered(batch)
        .then(() => batch.forEach((id) => state.delivered.add(id)))
        .catch(() => {})
        .finally(() => batch.forEach((id) => state.delivering.delete(id)));
    }
  }, [messages, onDelivered, state, userId]);
  useEffect(() => {
    const eligible = new Set(
      messages.filter((m) => m.senderId !== userId && m.ready !== false).map((m) => m.id),
    );
    const visible = new Set<string>();
    const mark = () => {
      if (document.visibilityState !== 'visible') return;
      const ids = [...visible].filter((id) => !state.read.has(id) && !state.reading.has(id));
      for (let offset = 0; offset < ids.length; offset += 100) {
        const batch = ids.slice(offset, offset + 100);
        batch.forEach((id) => state.reading.add(id));
        void onRead(batch)
          .then(() => batch.forEach((id) => state.read.add(id)))
          .catch(() => {})
          .finally(() => batch.forEach((id) => state.reading.delete(id)));
      }
    };
    const elements = [
      ...document.querySelectorAll<HTMLElement>('.chat-message[data-message-id]'),
    ].filter((element) => eligible.has(element.dataset.messageId!));
    let observer: IntersectionObserver | undefined;
    const fallback = () => {
      visible.clear();
      elements.forEach((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0)
          visible.add(element.dataset.messageId!);
      });
      mark();
    };
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const id = (entry.target as HTMLElement).dataset.messageId!;
            if (entry.isIntersecting) visible.add(id);
            else visible.delete(id);
          });
          mark();
        },
        { threshold: 0 },
      );
      elements.forEach((element) => observer!.observe(element));
    } else {
      fallback();
      document.addEventListener('scroll', fallback, true);
    }
    document.addEventListener('visibilitychange', mark);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', mark);
      document.removeEventListener('scroll', fallback, true);
    };
  }, [messages, onRead, state, userId]);
}
