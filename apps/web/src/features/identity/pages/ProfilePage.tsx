import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { IdentityErrorBanner } from '../components/IdentityErrorBanner.tsx';
import { useIdentityApi } from '../context.tsx';
import type { ReportTargetType } from '../types.ts';

export function ProfilePage() {
  const api = useIdentityApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const meQuery = useQuery({ queryKey: ['identity', 'me'], queryFn: () => api.getMe() });
  const rulesQuery = useQuery({
    queryKey: ['identity', 'rules', 'effective'],
    queryFn: () => api.getEffectiveRules(),
  });

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<unknown>(null);

  const [targetType, setTargetType] = useState<ReportTargetType>('USER');
  const [targetId, setTargetId] = useState('');
  const [reason, setReason] = useState('');
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const [reportErr, setReportErr] = useState<unknown>(null);

  useEffect(() => {
    if (meQuery.data) {
      setName(meQuery.data.name);
      setPhone(meQuery.data.phone ?? '');
    }
  }, [meQuery.data]);

  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    try {
      await api.updateMe({ name, phone: phone.trim() ? phone.trim() : null });
      await queryClient.invalidateQueries({ queryKey: ['identity', 'me'] });
      setProfileMsg('Profile saved.');
    } catch (err) {
      setProfileErr(err);
    }
  }

  async function handleLogout() {
    await api.logout();
    await queryClient.invalidateQueries();
    navigate('/login');
  }

  async function handleReportSubmit(event: FormEvent) {
    event.preventDefault();
    setReportMsg(null);
    setReportErr(null);
    try {
      const report = await api.createReport({ targetType, targetId, reason });
      setReportMsg(`Report submitted (ID: ${report.id}, status: ${report.status}).`);
      setTargetId('');
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['identity', 'admin', 'reports'] });
    } catch (err) {
      setReportErr(err);
    }
  }

  if (meQuery.isLoading) return <p className="ki-muted">Loading profile…</p>;
  if (meQuery.error) {
    return (
      <section className="ki-page">
        <h1>Profile</h1>
        <IdentityErrorBanner error={meQuery.error} />
      </section>
    );
  }

  const user = meQuery.data!;
  return (
    <section className="ki-page">
      <div className="ki-header-row">
        <div>
          <h1>My Profile</h1>
          <p className="ki-muted">
            {user.email} · <span className="ki-badge">{user.role}</span>{' '}
            <span
              className={`ki-badge ${user.status === 'ACTIVE' ? 'ki-badge-ok' : 'ki-badge-danger'}`}
            >
              {user.status}
            </span>
          </p>
        </div>
        <button type="button" className="ki-btn ki-btn-secondary" onClick={handleLogout}>
          Log out
        </button>
      </div>

      <form className="ki-card ki-form" onSubmit={handleSaveProfile}>
        <h2>Account Details</h2>
        <IdentityErrorBanner error={profileErr} />
        {profileMsg && <div className="ki-success">{profileMsg}</div>}
        <div className="ki-grid-2">
          <div className="ki-field">
            <label htmlFor="ki-prof-name">Name</label>
            <input
              id="ki-prof-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="ki-field">
            <label htmlFor="ki-prof-phone">Phone (optional)</label>
            <input
              id="ki-prof-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91-90000-00000"
            />
          </div>
          <div className="ki-field">
            <label>Date of birth</label>
            <input value={user.dateOfBirth} disabled />
          </div>
          <div className="ki-field">
            <label>Scope</label>
            <input value={`${user.region ?? 'GLOBAL'} / ${user.organization ?? 'none'}`} disabled />
          </div>
        </div>
        <div className="ki-actions">
          <button type="submit" className="ki-btn">
            Save profile
          </button>
        </div>
      </form>

      <div className="ki-card">
        <h2>Effective Rules (for my scope)</h2>
        <IdentityErrorBanner error={rulesQuery.error} />
        {rulesQuery.data && (
          <div className="ki-kv">
            {Object.entries(rulesQuery.data).map(([key, value]) => (
              <div key={key} className="ki-kv-item">
                <div className="ki-kv-key">{key}</div>
                <div className="ki-kv-value">{String(value)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <form className="ki-card ki-form" onSubmit={handleReportSubmit}>
        <h2>Submit a Report</h2>
        <IdentityErrorBanner error={reportErr} />
        {reportMsg && <div className="ki-success">{reportMsg}</div>}
        <div className="ki-grid-2">
          <div className="ki-field">
            <label htmlFor="ki-rep-type">Target type</label>
            <select
              id="ki-rep-type"
              value={targetType}
              onChange={(e) => setTargetType(e.target.value as ReportTargetType)}
            >
              <option value="USER">USER</option>
              <option value="GROUP">GROUP</option>
              <option value="PHOTO">PHOTO</option>
            </select>
          </div>
          <div className="ki-field">
            <label htmlFor="ki-rep-target">Target ID</label>
            <input
              id="ki-rep-target"
              required
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="UUID or demo ID"
            />
          </div>
        </div>
        <div className="ki-field">
          <label htmlFor="ki-rep-reason">Reason</label>
          <textarea
            id="ki-rep-reason"
            required
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Describe the issue…"
          />
        </div>
        <div className="ki-actions">
          <button type="submit" className="ki-btn">
            Submit report
          </button>
        </div>
      </form>
    </section>
  );
}
