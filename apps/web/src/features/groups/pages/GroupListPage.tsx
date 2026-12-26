import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { useIdentityApi } from '../../identity/context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { Icon } from '../../../ui/Icon.tsx';

export function GroupListPage() {
  const api = useGroupApi(),
    identity = useIdentityApi();
  const user = api.getCurrentUser();
  const [search, setSearch] = useState(''),
    [selected, setSelected] = useState('');
  const list = useInfiniteQuery({
    queryKey: ['groups', user.id],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.listMyGroups(pageParam, 50),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const me = useQuery({ queryKey: ['identity', 'me'], queryFn: () => identity.getMe() });
  const updates = useQuery({
    queryKey: ['home-updates', user.id],
    queryFn: () => api.listNotifications(undefined, 6),
  });
  const all = list.data?.pages.flatMap((page) => page.items) ?? [];
  const groups = all.filter((group) =>
    group.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const active = all.filter((group) => !group.disbandedAt);
  const group = active.find((g) => g.id === selected) ?? active[0];
  const firstName = (me.data?.name ?? user.name).split(' ')[0];
  const target = (feature: string) => (group ? `/groups/${group.id}/${feature}` : '/groups/new');
  return (
    <section className="kg-page ko-home">
      <div className="ko-welcome">
        <div>
          <p className="ko-eyebrow">YOUR PEOPLE. YOUR PLANS.</p>
          <h1>
            Hello, {firstName}
            <span className="ko-greeting-dot">✳</span>
          </h1>
          <p className="ko-subtitle">A little closer, even when you’re apart.</p>
        </div>
        <Link to="/groups/new" className="kg-btn kg-btn-primary ko-create-desktop">
          <Icon name="plus" size={18} />
          Create a group
        </Link>
      </div>
      <ErrorBanner error={list.error ?? me.error} />
      {active.length > 0 && (
        <label className="ko-group-selector">
          Your quick-access group
          <select
            aria-label="Quick access group"
            value={group?.id ?? ''}
            onChange={(e) => setSelected(e.target.value)}
          >
            {active.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="ko-feature-grid">
        <Link to={target('calls')} className="ko-feature ko-feature-call">
          <div className="ko-feature-title">
            <span className="ko-icon-bubble">
              <Icon name="call" size={24} />
            </span>
            <span>
              Good talks,
              <br />
              great company.
            </span>
            <Icon name="arrow" />
          </div>
          <div className="ko-call-copy">
            <span className="ko-feature-label">GROUP CALLS</span>
            <h2>
              Make time
              <br />
              for your people.
            </h2>
            <p>{group ? `Catch up with ${group.name}.` : 'Your next catch-up starts here.'}</p>
          </div>
          <div className="ko-wave" aria-hidden="true">
            {Array.from({ length: 31 }, (_, i) => (
              <i key={i} style={{ height: `${12 + ((i * 17 + 11) % 39)}px` }} />
            ))}
          </div>
          <div className="ko-feature-footer">
            <span>Start a conversation</span>
            <span className="ko-round-arrow">
              <Icon name="arrow" size={19} />
            </span>
          </div>
        </Link>
        <Link to={target('expenses')} className="ko-feature ko-feature-expense">
          <div className="ko-feature-title">
            <span className="ko-icon-bubble">
              <Icon name="wallet" size={24} />
            </span>
            <span>Shared expenses</span>
            <Icon name="arrow" />
          </div>
          <h2>
            Split it.
            <br />
            Settle up.
          </h2>
          <p>More memories, less math.</p>
          <span className="ko-feature-tag">All fair. All together.</span>
        </Link>
        <Link to={target('location')} className="ko-feature ko-feature-map">
          <div className="ko-feature-title">
            <span className="ko-icon-bubble">
              <Icon name="map" size={24} />
            </span>
            <span>Meet in the middle</span>
            <Icon name="arrow" />
          </div>
          <h2>
            Find your
            <br />
            way together.
          </h2>
          <p>Share a location. Make a plan.</p>
          <div className="ko-map-route" aria-hidden="true">
            <i />
            <span />
            <i />
          </div>
        </Link>
        <div className="ko-home-facts">
          <div>
            <span className="ko-fact-icon">
              <Icon name="groups" />
            </span>
            <span>
              Your groups
              <strong>
                {all.length}
                {list.hasNextPage ? '+' : ''}
              </strong>
            </span>
          </div>
          <Link to="/notifications">
            <span className="ko-fact-icon">
              <Icon name="bell" />
            </span>
            <span>
              Stay in the loop
              <strong>
                Updates <Icon name="arrow" size={16} />
              </strong>
            </span>
          </Link>
        </div>
      </div>
      <div className="ko-home-columns">
        <section id="your-groups" className="ko-groups-section">
          <div className="ko-section-heading">
            <h2>
              Your groups
              <span className="ko-count">
                {all.length}
                {list.hasNextPage ? '+' : ''}
              </span>
            </h2>
            <Link to="/invites">
              Join a group <Icon name="arrow" size={15} />
            </Link>
          </div>
          <label className="ko-search">
            <Icon name="search" size={19} />
            <input
              type="search"
              aria-label="Search groups"
              placeholder="Find your people…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {list.isPending ? (
            <p className="kg-muted" role="status">
              Finding your groups…
            </p>
          ) : groups.length === 0 ? (
            <div className="ko-empty">
              <span className="ko-icon-bubble">
                <Icon name="groups" size={28} />
              </span>
              <h3>{search ? 'No groups found' : 'Good things start with a group'}</h3>
              <p>
                {search
                  ? 'Try a different name.'
                  : 'Bring your friends, family or travel crew together.'}
              </p>
              <Link to="/groups/new" className="kg-btn kg-btn-primary">
                Create your first group <Icon name="plus" size={16} />
              </Link>
            </div>
          ) : (
            <div className="ko-group-list">
              {groups.map((g, i) => (
                <article className="ko-group-item" key={g.id}>
                  <span className={`ko-group-avatar ko-tone-${i % 4}`}>
                    <Icon name="groups" size={24} />
                  </span>
                  <div>
                    <h3>
                      <Link to={`/groups/${g.id}`}>{g.name}</Link>
                    </h3>
                    <p>
                      {g.disbandedAt
                        ? 'Disbanded'
                        : g.ownerId === user.id
                          ? 'Created by you'
                          : 'Your shared space'}
                      <span>·</span>
                      {new Date(g.createdAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </p>
                  </div>
                  <Link
                    to={`/groups/${g.id}`}
                    className="ko-group-open"
                    aria-label={`Open ${g.name}`}
                  >
                    <Icon name="arrow" />
                  </Link>
                </article>
              ))}
            </div>
          )}
          {list.hasNextPage && (
            <button
              className="kg-btn kg-btn-secondary kg-mt"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              Load more groups
            </button>
          )}
        </section>
        <section className="ko-updates-section">
          <div className="ko-section-heading">
            <h2>Latest updates</h2>
            <Link to="/notifications">
              See all <Icon name="arrow" size={15} />
            </Link>
          </div>
          <ErrorBanner error={updates.error} />
          {updates.isPending ? (
            <p className="kg-muted" role="status">
              Loading updates…
            </p>
          ) : updates.data?.items.length ? (
            <div className="ko-updates-list">
              {updates.data.items.slice(0, 4).map((n) => (
                <Link to="/notifications" key={n.id} className="ko-update-item">
                  <span className={`ko-update-icon ${n.readAt ? '' : 'ko-unread'}`}>
                    <Icon name={n.title === 'Incoming call' ? 'call' : 'bell'} size={19} />
                  </span>
                  <div>
                    <div className="ko-update-title">
                      <strong>{n.title}</strong>
                      <time>
                        {new Date(n.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </time>
                    </div>
                    <p>{n.body}</p>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="ko-updates-empty">
              <span className="ko-orbit-icon">
                <Icon name="spark" size={35} />
              </span>
              <h3>You’re all caught up.</h3>
              <p>
                Your group’s little moments
                <br />
                will show up here.
              </p>
            </div>
          )}
          <div className="ko-together-note">
            <Icon name="spark" size={16} />
            <p>Less planning. More being together.</p>
          </div>
        </section>
      </div>
    </section>
  );
}
