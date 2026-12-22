import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { AdminService } from '../../services/admin.service.ts';
import { getRequestUser, pageQuerySchema, uuidSchema } from './validation.ts';

const createReportSchema = z.object({
  targetType: z.enum(['USER', 'GROUP', 'PHOTO']),
  targetId: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(3).max(1000),
});

const reportStatusSchema = z.enum(['OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED']);

const listReportsQuerySchema = pageQuerySchema.extend({
  status: reportStatusSchema.optional(),
});

const updateReportSchema = z.object({
  status: reportStatusSchema,
});

export function createAdminController(admin: AdminService) {
  const createReport: RequestHandler = async (request, response) => {
    const user = getRequestUser(request);
    const body = createReportSchema.parse(request.body);
    const report = await admin.createReport({
      reporterId: user.id,
      targetType: body.targetType,
      targetId: body.targetId,
      reason: body.reason,
    });
    response.status(201).json(report);
  };

  const listUsers: RequestHandler = async (request, response) => {
    const query = pageQuerySchema.parse(request.query);
    const page = await admin.listUsers(query.limit, query.cursor);
    response.status(200).json(page);
  };

  const suspendUser: RequestHandler = async (request, response) => {
    const actor = getRequestUser(request);
    const targetId = uuidSchema.parse(request.params.id);
    await admin.suspendUser(actor.id, targetId);
    response.status(204).end();
  };

  const deleteUser: RequestHandler = async (request, response) => {
    const actor = getRequestUser(request);
    const targetId = uuidSchema.parse(request.params.id);
    await admin.deleteUser(actor.id, targetId);
    response.status(204).end();
  };

  const listReports: RequestHandler = async (request, response) => {
    const query = listReportsQuerySchema.parse(request.query);
    const page = await admin.listReports(query.limit, query.cursor, query.status);
    response.status(200).json(page);
  };

  const updateReport: RequestHandler = async (request, response) => {
    const actor = getRequestUser(request);
    const reportId = uuidSchema.parse(request.params.id);
    const body = updateReportSchema.parse(request.body);
    const updated = await admin.updateReportStatus(actor.id, reportId, body.status);
    response.status(200).json(updated);
  };

  const listAuditLogs: RequestHandler = async (request, response) => {
    const query = pageQuerySchema.parse(request.query);
    const page = await admin.listAuditLogs(query.limit, query.cursor);
    response.status(200).json(page);
  };

  return {
    createReport,
    listUsers,
    suspendUser,
    deleteUser,
    listReports,
    updateReport,
    listAuditLogs,
  };
}
