import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { IdentityErrorBanner } from '../components/IdentityErrorBanner.tsx';
import { useIdentityApi } from '../context.tsx';

export function AdminUsersPage() {
  const api = useIdentityApi();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);

  const usersQuery = useQuery({
    queryKey: ['identity', 'admin', 'users'],
    queryFn: () => api.listAdminUsers(),
  });
  const auditQuery = useQuery({
    queryKey: ['identity', 'admin', 'audit'],
    queryFn: () => api.listAuditLogs(),
  });

  async function handleSuspend(userId: string) {
    setActionError(null);
    try {
      await api.suspendUser(userId);
      await queryClient.invalidateQueries({ queryKey: ['identity', 'admin'] });
    } catch (err) {
      setActionError(err);
    }
  }

  async function handleDelete(userId: string) {
    setActionError(null);
    try {
      await api.deleteUser(userId);
      await queryClient.invalidateQueries({ queryKey: ['identity', 'admin'] });
    } catch (err) {
      setActionError(err);
    }
  }

  const normalized = search.trim().toLowerCase();
  const filteredUsers = (usersQuery.data?.items ?? []).filter(
    (user) =>
      !normalized ||
      user.name.toLowerCase().includes(normalized) ||
      user.email.toLowerCase().includes(normalized),
  );

  return (
    <section className="ki-page">
      <div className="ki-header-row">
        <div>
          <h1>Admin · Users</h1>
          <p className="ki-muted">
            Switch the demo user dropdown to <strong>Admin (ADMIN)</strong> to manage accounts.
          </p>
        </div>
        <div className="ki-field">
          <input
            placeholder="Filter by name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <IdentityErrorBanner error={usersQuery.error || actionError} />

      {usersQuery.data && (
        <div className="ki-card ki-table-wrap">
          <table className="ki-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Scope</th>
                <th>Role</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((user) => (
                <tr key={user.id}>
                  <td>{user.name}</td>
                  <td>{user.email}</td>
                  <td>
                    {user.region ?? '—'} / {user.organization ?? '—'}
                  </td>
                  <td>
                    <span className="ki-badge">{user.role}</span>
                  </td>
                  <td>
                    <span
                      className={`ki-badge ${user.status === 'ACTIVE' ? 'ki-badge-ok' : 'ki-badge-danger'}`}
                    >
                      {user.status}
                    </span>
                  </td>
                  <td>
                    <div className="ki-actions">
                      <button
                        type="button"
                        className="ki-btn ki-btn-secondary"
                        disabled={user.status === 'SUSPENDED'}
                        onClick={() => handleSuspend(user.id)}
                      >
                        Suspend
                      </button>
                      <button
                        type="button"
                        className="ki-btn ki-btn-danger"
                        disabled={user.status === 'SUSPENDED'}
                        onClick={() => handleDelete(user.id)}
                      >
                        Deactivate
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {auditQuery.data && (
        <div className="ki-card ki-table-wrap">
          <h2>Recent Audit Log</h2>
          <table className="ki-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {auditQuery.data.items.map((entry) => (
                <tr key={entry.id}>
                  <td>{new Date(entry.createdAt).toLocaleString()}</td>
                  <td>
                    <code>{entry.action}</code>
                  </td>
                  <td>
                    {entry.entity}: <code>{entry.entityId}</code>
                  </td>
                  <td>
                    <code>{JSON.stringify(entry.details)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
