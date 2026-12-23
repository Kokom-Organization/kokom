import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { IdentityErrorBanner } from '../components/IdentityErrorBanner.tsx';
import { useIdentityApi } from '../context.tsx';
import type { ReportStatus } from '../types.ts';

const STATUS_BADGE: Record<ReportStatus, string> = {
  OPEN: 'ki-badge-danger',
  REVIEWING: 'ki-badge-warn',
  RESOLVED: 'ki-badge-ok',
  DISMISSED: '',
};

export function AdminReportsPage() {
  const api = useIdentityApi();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<'ALL' | ReportStatus>('ALL');
  const [actionError, setActionError] = useState<unknown>(null);

  const reportsQuery = useQuery({
    queryKey: ['identity', 'admin', 'reports', statusFilter],
    queryFn: () => api.listAdminReports(statusFilter === 'ALL' ? undefined : statusFilter),
  });

  async function handleStatusChange(reportId: string, status: ReportStatus) {
    setActionError(null);
    try {
      await api.updateReportStatus(reportId, status);
      await queryClient.invalidateQueries({ queryKey: ['identity', 'admin'] });
    } catch (err) {
      setActionError(err);
    }
  }

  return (
    <section className="ki-page">
      <div className="ki-header-row">
        <div>
          <h1>Admin · Reports Queue</h1>
          <p className="ki-muted">
            Review reports submitted against users, groups, or photos. Requires{' '}
            <strong>ADMIN</strong> role.
          </p>
        </div>
        <div className="ki-field">
          <select
            aria-label="Filter reports by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ReportStatus)}
          >
            <option value="ALL">All statuses</option>
            <option value="OPEN">OPEN</option>
            <option value="REVIEWING">REVIEWING</option>
            <option value="RESOLVED">RESOLVED</option>
            <option value="DISMISSED">DISMISSED</option>
          </select>
        </div>
      </div>

      <IdentityErrorBanner error={reportsQuery.error || actionError} />

      {reportsQuery.data && (
        <div className="ki-card ki-table-wrap">
          {reportsQuery.data.items.length === 0 ? (
            <p className="ki-muted">No reports match this status filter.</p>
          ) : (
            <table className="ki-table">
              <thead>
                <tr>
                  <th>Target</th>
                  <th>Reason</th>
                  <th>Reporter</th>
                  <th>Status</th>
                  <th>Update</th>
                </tr>
              </thead>
              <tbody>
                {reportsQuery.data.items.map((report) => (
                  <tr key={report.id}>
                    <td>
                      <span className="ki-badge">{report.targetType}</span>{' '}
                      <code>{report.targetId}</code>
                    </td>
                    <td>{report.reason}</td>
                    <td>
                      <code>{report.reporterId}</code>
                    </td>
                    <td>
                      <span className={`ki-badge ${STATUS_BADGE[report.status]}`}>
                        {report.status}
                      </span>
                    </td>
                    <td>
                      <select
                        aria-label={`Status for report ${report.id}`}
                        value={report.status}
                        onChange={(e) =>
                          handleStatusChange(report.id, e.target.value as ReportStatus)
                        }
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="REVIEWING">REVIEWING</option>
                        <option value="RESOLVED">RESOLVED</option>
                        <option value="DISMISSED">DISMISSED</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
