import { CACHE_KEYS } from '../cache/valkey.ts';
import type { IdentityCache } from '../cache/valkey.ts';
import type { IdentityRepository } from '../repositories/identity.repo.ts';
import { toAuditLogDto, toPublicUser, toReportDto } from '../types.ts';
import type {
  AuditLogDto,
  PageResult,
  PublicUserDto,
  ReportDto,
  ReportStatus,
  ReportTargetType,
} from '../types.ts';

export interface AdminService {
  createReport(input: {
    reporterId: string;
    targetType: ReportTargetType;
    targetId: string;
    reason: string;
  }): Promise<ReportDto>;
  listReports(
    limit: number,
    cursor?: string,
    status?: ReportStatus,
  ): Promise<PageResult<ReportDto>>;
  updateReportStatus(actorId: string, reportId: string, status: ReportStatus): Promise<ReportDto>;
  listUsers(limit: number, cursor?: string): Promise<PageResult<PublicUserDto>>;
  suspendUser(actorId: string, targetUserId: string): Promise<void>;
  deleteUser(actorId: string, targetUserId: string): Promise<void>;
  listAuditLogs(limit: number, cursor?: string): Promise<PageResult<AuditLogDto>>;
}

export function createAdminService(repo: IdentityRepository, cache: IdentityCache): AdminService {
  return {
    async createReport(input) {
      const report = await repo.createReport(input);
      return toReportDto(report);
    },
    async listReports(limit, cursor, status) {
      const page = await repo.listReports(limit, cursor, status);
      return { items: page.items.map(toReportDto), nextCursor: page.nextCursor };
    },
    async updateReportStatus(actorId, reportId, status) {
      const updated = await repo.updateReportStatus(reportId, status);
      await repo.createAuditLog({
        actorId,
        action: 'REPORT_STATUS_UPDATED',
        entity: 'report',
        entityId: reportId,
        details: { status },
      });
      return toReportDto(updated);
    },
    async listUsers(limit, cursor) {
      const page = await repo.listUsers(limit, cursor);
      return { items: page.items.map(toPublicUser), nextCursor: page.nextCursor };
    },
    async suspendUser(actorId, targetUserId) {
      await repo.updateUserStatus(targetUserId, 'SUSPENDED');
      await repo.revokeAllUserRefreshTokens(targetUserId, new Date());
      await cache.del(CACHE_KEYS.user(targetUserId));
      await repo.createAuditLog({
        actorId,
        action: 'USER_SUSPENDED',
        entity: 'user',
        entityId: targetUserId,
        details: {},
      });
    },
    // NOTE: Keeps current schema status CHECK ('ACTIVE', 'SUSPENDED') intact until M1-SH-01
    // approves the DELETED status & nullable profile amendment (see INTEGRATION-REQUESTS.md).
    async deleteUser(actorId, targetUserId) {
      await repo.updateUserStatus(targetUserId, 'SUSPENDED');
      await repo.revokeAllUserRefreshTokens(targetUserId, new Date());
      await cache.del(CACHE_KEYS.user(targetUserId));
      await repo.createAuditLog({
        actorId,
        action: 'USER_DEACTIVATED',
        entity: 'user',
        entityId: targetUserId,
        details: { note: 'Pending DELETED status schema amendment approval' },
      });
    },
    async listAuditLogs(limit, cursor) {
      const page = await repo.listAuditLogs(limit, cursor);
      return { items: page.items.map(toAuditLogDto), nextCursor: page.nextCursor };
    },
  };
}
