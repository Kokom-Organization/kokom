import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useWorkspaceGroups } from './groups.ts';
import { sections, type Section } from './sections.ts';
import { SearchField, EmptyState } from './components.tsx';
import { GroupAvatar } from './Workspace.tsx';
import { ErrorBanner } from '../features/groups/components/ErrorBanner.tsx';
import { Icon } from '../ui/Icon.tsx';

export function SectionSidebar({
  section,
  admin,
}: {
  section: Exclude<Section, 'chats'>;
  admin: boolean;
}) {
  const location = useLocation();
  const list = useWorkspaceGroups();
  const [search, setSearch] = useState('');
  const tool = sections[section];
  const groups = list.groups.filter((group) =>
    group.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <aside className="ws-conversations ws-section-sidebar" aria-label={`${tool.title} navigation`}>
      <div className="ws-list-heading">
        <h2>{tool.title}</h2>
        {section === 'groups' && (
          <Link
            to="/groups/new"
            className="ws-icon-button"
            aria-label="New group"
            title="New group"
          >
            <Icon name="plus" />
          </Link>
        )}
      </div>
      {section === 'settings' || section === 'profile' ? (
        <nav className="ws-settings-links" aria-label="Settings sections">
          <Link to="/profile" aria-current={location.pathname === '/profile' ? 'page' : undefined}>
            <Icon name="user" />
            My profile
          </Link>
          <Link
            to="/settings"
            aria-current={location.pathname === '/settings' ? 'page' : undefined}
          >
            <Icon name="settings" />
            Settings
          </Link>
          <Link to="/notifications">
            <Icon name="bell" />
            Notifications
          </Link>
          <Link to="/invites">
            <Icon name="invite" />
            Invitations
          </Link>
          {admin && (
            <>
              <Link to="/admin/users">Manage users</Link>
              <Link to="/admin/groups">Manage groups</Link>
              <Link to="/admin/rules">Application rules</Link>
              <Link to="/admin/reports">Reports</Link>
            </>
          )}
        </nav>
      ) : (
        <>
          <SearchField
            label={`Search ${tool.title.toLowerCase()} groups`}
            value={search}
            onChange={setSearch}
            placeholder="Search groups"
          />
          <p className="ws-sidebar-caption">
            {section === 'groups' ? 'Your groups' : 'Browse by group'}
          </p>
          <div className="ws-conversation-list">
            <Link
              className="ws-sidebar-overview"
              to={tool.href}
              aria-current={location.pathname === tool.href ? 'page' : undefined}
            >
              <Icon name={tool.icon} />
              {section === 'groups' ? 'All groups' : `All ${tool.title.toLowerCase()}`}
            </Link>
            <ErrorBanner error={list.error} />
            {list.isPending && (
              <p className="ws-list-status" role="status">
                Loading groups…
              </p>
            )}
            {list.isError && (
              <button className="ws-retry" onClick={() => void list.refetch()}>
                Try again
              </button>
            )}
            {groups.map((group) => {
              const href = `/groups/${group.id}${tool.suffix}`;
              return (
                <Link
                  key={group.id}
                  to={href}
                  className="ws-sidebar-group"
                  aria-current={location.pathname.startsWith(href) ? 'page' : undefined}
                >
                  <GroupAvatar name={group.name} id={group.id} image={group.avatarUrl} />
                  <span>
                    <strong>{group.name}</strong>
                    <small>
                      {group.disbandedAt
                        ? 'Read-only group'
                        : section === 'groups'
                          ? 'Members & information'
                          : `View ${tool.title.toLowerCase()}`}
                    </small>
                  </span>
                </Link>
              );
            })}
            {!list.isPending && !list.isError && !groups.length && (
              <EmptyState
                icon={tool.icon}
                title={search ? 'No matches' : 'No groups yet'}
                action={!search && <Link to="/groups/new">Create a group</Link>}
              >
                {search ? 'Try another group name.' : 'Create a group or join with an invitation.'}
              </EmptyState>
            )}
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
          <Link to="/profile" className="ws-sidebar-footer">
            <Icon name="user" size={17} />
            My profile
          </Link>
          <Link to="/invites" className="ws-sidebar-footer">
            <Icon name="invite" size={17} />
            Join with an invitation
          </Link>
        </>
      )}
    </aside>
  );
}
