import { useQuery } from '@tanstack/react-query';
import { NavLink } from 'react-router-dom';
import { useIdentityApi } from '../features/identity/context.tsx';
import { Icon } from './Icon.tsx';

export function AppHeader({ signedIn, admin }: { signedIn: boolean; admin: boolean }) {
  const identity = useIdentityApi();
  const me = useQuery({
    queryKey: ['identity', 'me'],
    queryFn: () => identity.getMe(),
    enabled: signedIn,
  });
  const name = me.data?.name ?? 'Your profile';
  return (
    <header className="ko-header">
      <div className="ko-header-inner">
        <NavLink to="/groups" className="ko-brand" aria-label="Kokom home">
          <span className="ko-brand-mark">
            <i />
            <i />
            <i />
          </span>
          kokom<span className="ko-brand-dot">.</span>
        </NavLink>
        <nav className="ko-desktop-nav" aria-label="Main navigation">
          {signedIn ? (
            <>
              <NavLink end to="/groups">
                My space
              </NavLink>
              <NavLink to="/invites">Invites</NavLink>
              <NavLink to="/notifications">Updates</NavLink>
              {admin && (
                <details className="ko-admin-menu">
                  <summary>
                    Admin <Icon name="more" size={16} />
                  </summary>
                  <div>
                    <NavLink to="/admin/groups">Groups</NavLink>
                    <NavLink to="/admin/users">Users</NavLink>
                    <NavLink to="/admin/rules">Rules</NavLink>
                    <NavLink to="/admin/reports">Reports</NavLink>
                  </div>
                </details>
              )}
            </>
          ) : (
            <>
              <NavLink to="/login">Log in</NavLink>
              <NavLink to="/signup">
                Join Kokom <Icon name="arrow" size={16} />
              </NavLink>
            </>
          )}
        </nav>
        {signedIn && (
          <NavLink to="/profile" className="ko-profile-chip" aria-label="Profile">
            <span className="ko-avatar">{name.charAt(0).toUpperCase()}</span>
            <span>{name}</span>
            <Icon name="more" size={17} />
          </NavLink>
        )}
      </div>
    </header>
  );
}
export function MobileDock() {
  return (
    <nav className="ko-dock" aria-label="Mobile navigation">
      <NavLink end to="/groups" aria-label="Groups">
        <Icon name="home" />
        <span>Home</span>
      </NavLink>
      <NavLink to="/invites" aria-label="Invites">
        <Icon name="invite" />
        <span>Invites</span>
      </NavLink>
      <NavLink to="/groups/new" className="ko-dock-create" aria-label="Create group">
        <Icon name="plus" size={27} />
      </NavLink>
      <NavLink to="/notifications" aria-label="Notifications">
        <Icon name="bell" />
        <span>Updates</span>
      </NavLink>
      <NavLink to="/profile" aria-label="Profile">
        <Icon name="user" />
        <span>You</span>
      </NavLink>
    </nav>
  );
}
