import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useIdentityApi } from '../features/identity/context.tsx';
import { useGroupApi } from '../features/groups/context.tsx';
import { useChatApi, type ConversationPreview } from '../features/chat/api.tsx';
import { ErrorBanner } from '../features/groups/components/ErrorBanner.tsx';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { useWorkspace } from './context.tsx';
import { useWorkspaceGroups } from './groups.ts';
import { useSecureApi } from '../features/secure/api.tsx';
import { sectionFor } from './sections.ts';
import {
  ChatContextMenu,
  ConversationItem,
  type MenuChat,
  type MenuPosition,
} from './ChatContextMenu.tsx';
import { ConfirmAction } from '../features/groups/components/ConfirmAction.tsx';
import { chatThemeStyle, useChatSettings } from './chat-settings.ts';

export function GroupAvatar({ name, id }: { name: string; id: string }) {
  const tone = [...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5;
  return (
    <span className={`ws-avatar ws-tone-${tone}`} aria-hidden="true">
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p.charAt(0))
        .join('')
        .toUpperCase()}
    </span>
  );
}
function preview(message?: ConversationPreview, hidden = false) {
  if (!message) return 'Start a conversation';
  if (hidden) return 'New message';
  if (message.type === 'ENCRYPTED') return `${message.senderName}: Encrypted message`;
  const content =
    message.text ??
    {
      VOICE: 'Voice message',
      PHOTO: 'Photo',
      EXPENSE: 'Shared expense',
      EVENT: 'Shared event',
      LOCATION: 'Shared location',
    }[message.type as Exclude<ConversationPreview['type'], 'TEXT' | 'ENCRYPTED'>] ??
    'Message';
  return `${message.senderName}: ${content}`;
}
const navigation: Array<[string, string, IconName]> = [
  ['/groups', 'Chats', 'chat'],
  ['/calls', 'Calls', 'call'],
  ['/media', 'Media', 'photo'],
  ['/expenses', 'Expenses', 'wallet'],
  ['/events', 'Events', 'calendar'],
  ['/profile', 'Profile', 'user'],
  ['/settings', 'Settings', 'settings'],
];

export function Workspace({ children, admin }: { children: ReactNode; admin: boolean }) {
  const location = useLocation();
  const identity = useIdentityApi();
  const api = useGroupApi();
  const user = api.getCurrentUser();
  const { settings: chatSettings } = useChatSettings(user.id);
  const me = useQuery({ queryKey: ['identity', 'me'], queryFn: () => identity.getMe() });
  const notifications = useQuery({
    queryKey: ['notifications', user.id],
    queryFn: () => api.listNotifications(undefined, 50),
    refetchInterval: 15000,
  });
  const unread = notifications.data?.items.filter((n) => !n.readAt).length ?? 0;
  const home = location.pathname === '/groups';
  const section = sectionFor(location.pathname);
  const showChatList =
    section === 'chats' && /^\/(groups|private|secure)(\/|$)/.test(location.pathname);
  const inRoom = /^\/(groups|private)\/[^/]+\/calls\/[^/]+\/?$/.test(location.pathname);
  const name = me.data?.name ?? user.name;
  return (
    <div
      className={`ws-app${home ? ' ws-home' : ' ws-focused'}${inRoom ? ' ws-in-call' : ''}`}
      style={chatThemeStyle(chatSettings)}
      data-chat-theme={chatSettings.themeApplied ? 'custom' : undefined}
    >
      <a href={home ? '#conversation-list' : '#main-content'} className="ws-skip">
        Skip to content
      </a>
      <header className="ws-topbar">
        <Link to="/groups" className="ws-brand" aria-label="Kokom home">
          <span className="ws-brand-icon">
            <Icon name="chat" size={21} />
          </span>
          kokom<span className="ws-brand-dot">.</span>
        </Link>
        <NavLink to="/profile" className="ws-sidebar-profile" aria-label="Your profile">
          <span className="ws-sidebar-profile-avatar">{name.charAt(0).toUpperCase()}</span>
          <span className="ws-sidebar-profile-info">
            <strong>{name}</strong>
            <small>View your profile</small>
          </span>
        </NavLink>
        <nav className="ws-primary-nav" aria-label="Main navigation">
          {navigation.map(([to, label, icon]) => (
            <Link
              key={to}
              to={to}
              title={label}
              aria-label={label}
              aria-current={section === sectionFor(to) ? 'page' : undefined}
              className={section === sectionFor(to) ? 'active' : ''}
            >
              <Icon name={icon} size={18} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="ws-top-actions">
          <NavLink
            to="/notifications"
            className="ws-icon-button"
            aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
            title="Notifications"
          >
            <Icon name="bell" />
            <span>Notifications</span>
            {unread > 0 && <span className="ws-notification-dot" />}
          </NavLink>
        </div>
      </header>
      <div className={`ws-body ${showChatList ? 'ws-chat-body' : 'ws-single-pane'}`}>
        {showChatList && <ConversationList />}
        <main className="ws-content" id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}

function ConversationList() {
  const list = useWorkspaceGroups();
  const chat = useChatApi();
  const secure = useSecureApi();
  const groups = useGroupApi();
  const user = groups.getCurrentUser();
  const { settings: chatSettings } = useChatSettings(user.id);
  const { preferences, change, storageError } = useWorkspace();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [menu, setMenu] = useState<{ chat: MenuChat; position: MenuPosition }>();
  const [confirmation, setConfirmation] = useState<{ chat: MenuChat; kind: 'delete' | 'leave' }>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const location = useLocation();
  useEffect(closeMenu, [location.pathname, closeMenu]);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [localFilter, setFilter] = useState('All');
  const filter = location.pathname === '/groups' ? (params.get('view') ?? 'All') : localFilter;
  const selected = /^\/(groups|secure|private)\/([^/]+)/.exec(location.pathname)?.[2];
  const directs = useQuery({
    queryKey: ['private-chats', user.id],
    queryFn: secure.directs,
    enabled: import.meta.env.VITE_API_MODE !== 'fake',
    refetchInterval: 15000,
  });
  const privateChats = (directs.data ?? []).filter(
    (room) =>
      room.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      (!preferences[room.id]?.deletedAt ||
        Boolean(room.latestAt && room.latestAt > preferences[room.id].deletedAt!)) &&
      (filter !== 'Archived' || preferences[room.id]?.archived) &&
      (filter !== 'Favourites' || preferences[room.id]?.favourite) &&
      (filter !== 'Unread' || Boolean(room.unread)),
  );
  const groupIds = list.groups.map((group) => group.id);
  // One bounded batch per 100 groups avoids a polling request for every conversation.
  const previews = useQuery({
    queryKey: ['chat-previews', user.id, groupIds],
    queryFn: async () => {
      const items: Array<{ groupId: string; message: ConversationPreview | null }> = [];
      for (let offset = 0; offset < groupIds.length; offset += 100) {
        items.push(...(await chat.previews(groupIds.slice(offset, offset + 100))).items);
      }
      return new Map(items.map((item) => [item.groupId, item.message]));
    },
    enabled: groupIds.length > 0,
    refetchInterval: 15000,
  });
  const visible = list.groups
    .map((group) => ({
      group,
      latest: previews.data?.get(group.id) ?? undefined,
      previewError: previews.isError,
    }))
    .filter(({ group, latest }) => {
      const pref = preferences[group.id];
      const unread =
        latest && latest.senderId !== user.id && (!pref?.seenAt || latest.createdAt > pref.seenAt);
      return (
        group.name.toLowerCase().includes(search.trim().toLowerCase()) &&
        (!pref?.deletedAt || Boolean(latest && latest.createdAt > pref.deletedAt)) &&
        (filter !== 'Archived' || pref?.archived) &&
        (filter !== 'Favourites' || pref?.favourite) &&
        (filter !== 'Unread' || unread)
      );
    })
    .sort((a, b) =>
      (b.latest?.createdAt ?? b.group.updatedAt).localeCompare(
        a.latest?.createdAt ?? a.group.updatedAt,
      ),
    );
  const rows = [
    ...privateChats.map((room) => ({
      chat: { id: room.id, name: room.name, href: `/secure/${room.id}`, group: false } as MenuChat,
      date: room.latestAt,
      summary: room.latestAt ? 'Encrypted message' : 'Start a private conversation',
      detail: 'Private conversation',
      unread: Boolean(room.unread),
    })),
    ...visible.map(({ group, latest, previewError }) => ({
      chat: {
        id: group.id,
        name: group.name,
        href: `/groups/${group.id}${latest?.type === 'ENCRYPTED' ? '/secure' : ''}`,
        group: true,
        owner: group.ownerId === user.id,
        readOnly: Boolean(group.disbandedAt),
      } as MenuChat,
      date: latest?.createdAt ?? group.updatedAt,
      summary: group.disbandedAt
        ? 'Read-only group'
        : previewError
          ? 'Preview unavailable'
          : preview(latest, chatSettings.hidePreviews),
      detail: group.ownerId === user.id ? 'Created by you' : 'Group conversation',
      unread: Boolean(
        latest &&
          latest.senderId !== user.id &&
          (!preferences[group.id]?.seenAt || latest.createdAt > preferences[group.id].seenAt!),
      ),
    })),
  ].sort(
    (a, b) =>
      Number(Boolean(preferences[b.chat.id]?.pinned)) -
        Number(Boolean(preferences[a.chat.id]?.pinned)) ||
      (b.date ?? '').localeCompare(a.date ?? ''),
  );
  async function confirmAction() {
    if (!confirmation) return;
    const { chat, kind } = confirmation;
    if (kind === 'delete') {
      change(chat.id, { deletedAt: new Date().toISOString(), pinned: false, favourite: false });
      try {
        sessionStorage.removeItem(`kokom.draft.${user.id}.${chat.id}`);
      } catch {
        /* Session storage may be unavailable. */
      }
      setConfirmation(undefined);
      if (selected === chat.id) navigate('/groups');
      return;
    }
    if (chat.owner) {
      setConfirmation(undefined);
      navigate(`/groups/${chat.id}/members`);
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await groups.leaveGroup(chat.id);
      await client.invalidateQueries({ queryKey: ['groups'] });
      setConfirmation(undefined);
      if (selected === chat.id) navigate('/groups');
    } catch (error) {
      setActionError(error);
    } finally {
      setBusy(false);
    }
  }
  function chooseFilter(value: string) {
    setFilter(value);
    if (location.pathname === '/groups') setParams(value === 'All' ? {} : { view: value });
  }
  return (
    <aside
      className="ws-conversations"
      aria-label="Conversations"
      id="conversation-list"
      tabIndex={-1}
    >
      <div className="ws-list-heading">
        <div>
          <h2>Chats</h2>
          <span className="ws-count">
            {rows.length}
            {list.hasNextPage ? '+' : ''}
          </span>
        </div>
        <div>
          <Link
            to="/private"
            className="ws-icon-button"
            aria-label="Private conversations"
            title="Private conversations"
          >
            <Icon name="user" />
          </Link>
          <Link
            to="/groups/new"
            className="ws-icon-button"
            aria-label="New group"
            title="New group"
          >
            <Icon name="plus" />
          </Link>
        </div>
      </div>
      <label className="ws-search">
        <Icon name="search" size={17} />
        <input
          type="search"
          placeholder="Search your conversations"
          aria-label="Search groups"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="ws-filters" aria-label="Conversation filters">
        {['All', 'Unread', 'Favourites'].map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => chooseFilter(value)}
          >
            {value}
          </button>
        ))}
      </div>
      <div className="ws-conversation-scroll">
        <ErrorBanner error={list.error} />
        {list.isPending && (
          <p className="ws-list-status" role="status">
            Loading your conversations…
          </p>
        )}
        {list.isError && (
          <button className="ws-retry" onClick={() => void list.refetch()}>
            Try again
          </button>
        )}
        {!list.isPending && !list.isError && !visible.length && !privateChats.length && (
          <div className="ws-list-empty">
            <Icon
              name={filter === 'Favourites' ? 'star' : filter === 'Archived' ? 'archive' : 'chat'}
              size={32}
            />
            <h2>
              {search
                ? 'No matching groups'
                : filter === 'Unread'
                  ? 'You’re all caught up'
                  : filter === 'Favourites'
                    ? 'Your favourites live here'
                    : filter === 'Archived'
                      ? 'No archived chats'
                      : 'Start something together'}
            </h2>
            <p>
              {search
                ? 'Try another group name.'
                : filter === 'Favourites'
                  ? 'Right-click a chat, or touch and hold it, to add it to favourites.'
                  : filter === 'Archived'
                    ? 'Archived chats stay available here.'
                    : filter === 'Unread'
                      ? 'New messages will appear here.'
                      : 'Create a group or join with an invitation.'}
            </p>
            {filter === 'All' && !search && (
              <Link to="/groups/new" className="kg-btn kg-btn-primary">
                Create a group
              </Link>
            )}
          </div>
        )}
        {rows.map(({ chat: item, date, summary, detail, unread }) => (
          <ConversationItem
            key={item.id}
            className={`ws-conversation${selected === item.id ? ' selected' : ''}`}
            onMenu={(position) => setMenu({ chat: item, position })}
          >
            <Link
              to={item.href}
              aria-current={selected === item.id ? 'page' : undefined}
              aria-haspopup="menu"
            >
              <GroupAvatar name={item.name} id={item.id} />
              <div className="ws-conversation-copy">
                <div>
                  <strong>{item.name}</strong>
                  {preferences[item.id]?.pinned && (
                    <span className="ws-pin" aria-label="Pinned chat">
                      <Icon name="pin" size={14} />
                    </span>
                  )}
                  {date && (
                    <time dateTime={date}>
                      {new Date(date).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </time>
                  )}
                </div>
                <p>{summary}</p>
                <small>
                  {detail}
                  {unread && <span className="ws-unread" aria-label="Unread messages" />}
                </small>
              </div>
            </Link>
          </ConversationItem>
        ))}
        {list.hasNextPage && (
          <button
            className="ws-load-more"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {list.isFetchingNextPage ? 'Loading…' : 'Load more groups'}
          </button>
        )}
      </div>
      {storageError && (
        <div className="ws-sidebar-footer">
          <span role="status">Preferences apply to this tab. Browser storage is unavailable.</span>
        </div>
      )}
      {menu && (
        <ChatContextMenu
          chat={menu.chat}
          position={menu.position}
          pinned={Boolean(preferences[menu.chat.id]?.pinned)}
          favourite={Boolean(preferences[menu.chat.id]?.favourite)}
          onClose={closeMenu}
          onPin={() => change(menu.chat.id, { pinned: !preferences[menu.chat.id]?.pinned })}
          onFavourite={() =>
            change(menu.chat.id, { favourite: !preferences[menu.chat.id]?.favourite })
          }
          onDelete={() => {
            setActionError(null);
            setConfirmation({ chat: menu.chat, kind: 'delete' });
          }}
          onLeave={() => {
            setActionError(null);
            setConfirmation({ chat: menu.chat, kind: 'leave' });
          }}
        />
      )}
      {confirmation && (
        <ConfirmAction
          title={
            confirmation.kind === 'delete'
              ? 'Delete this chat?'
              : confirmation.chat.owner
                ? 'Transfer ownership before leaving'
                : 'Leave this group?'
          }
          label={
            confirmation.kind === 'delete'
              ? 'Delete chat'
              : confirmation.chat.owner
                ? 'Manage members'
                : 'Leave group'
          }
          pending={busy}
          onClose={() => setConfirmation(undefined)}
          onConfirm={() => void confirmAction()}
        >
          {confirmation.kind === 'delete'
            ? 'This clears the chat on this device and removes it from your chat list until a new message arrives. Shared messages and group membership stay in place.'
            : confirmation.chat.owner
              ? 'Choose another owner in member management before leaving this group.'
              : 'You will lose access to this group and need a new invitation to return.'}
          {Boolean(actionError) && (
            <span role="alert" className="ws-confirm-error">
              {actionError instanceof Error
                ? actionError.message
                : 'This action could not be completed. Try again.'}
            </span>
          )}
        </ConfirmAction>
      )}
    </aside>
  );
}
