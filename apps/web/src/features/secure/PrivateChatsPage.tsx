import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSecureApi } from './api.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { Icon } from '../../ui/Icon.tsx';
export function PrivateChatsPage() {
  const api = useSecureApi(),
    navigate = useNavigate(),
    uid = useGroupApi().getCurrentUser().id;
  const [search, setSearch] = useState('');
  const chats = useQuery({
    queryKey: ['private-chats', uid],
    queryFn: api.directs,
    refetchInterval: 15000,
  });
  const contacts = useQuery({ queryKey: ['private-contacts', uid], queryFn: api.contacts });
  const start = useMutation({
    mutationFn: api.startDirect,
    onSuccess: (room) => navigate(`/secure/${room.id}`),
  });
  return (
    <section className="kg-page ws-tools">
      <div className="ws-tool-heading">
        <span>
          <Icon name="chat" size={28} />
        </span>
        <div>
          <p className="ws-eyebrow">JUST BETWEEN YOU</p>
          <h1>Private conversations</h1>
        </div>
      </div>
      <p className="ws-tool-description">
        An encrypted space for one-to-one conversations. Start with someone from your groups.
      </p>
      <ErrorBanner error={chats.error ?? contacts.error ?? start.error} />
      <label className="ws-search">
        <Icon name="search" size={18} />
        <input
          type="search"
          aria-label="Search contacts"
          placeholder="Find someone in your circle"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <h2 className="secure-section-title">Your conversations</h2>
      <div className="ws-tool-groups">
        {chats.data
          ?.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
          .map((p) => (
            <Link to={`/secure/${p.id}`} key={p.id} className="ws-tool-group">
              <span className="ws-avatar ws-tone-0">{p.name.charAt(0)}</span>
              <div>
                <h2>{p.name}</h2>
                <p>End-to-end encrypted</p>
              </div>
              <Icon name="arrow" size={18} />
            </Link>
          ))}
      </div>
      {chats.data?.length === 0 && (
        <p className="kg-muted">Your private conversations will appear here.</p>
      )}
      <h2 className="secure-section-title">Start a conversation</h2>
      {contacts.isPending && <p role="status">Finding your contacts…</p>}
      <div className="secure-contacts">
        {contacts.data
          ?.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
          .map((p) => (
            <button
              key={p.userId}
              disabled={start.isPending}
              onClick={() => start.mutate(p.userId)}
            >
              <span className="ws-avatar ws-tone-2">{p.name.charAt(0)}</span>
              <span>{p.name}</span>
              <Icon name="plus" size={18} />
            </button>
          ))}
      </div>
      <p className="kg-muted kg-small">
        Private chats are limited to people you share a group with. Your recovery secret links your
        browser and Android chat keys.
      </p>
      <Link to="/groups">Back to group chats</Link>
    </section>
  );
}
