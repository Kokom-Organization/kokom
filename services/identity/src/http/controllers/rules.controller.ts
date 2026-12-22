import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { RulesService } from '../../services/rules.service.ts';
import { getRequestUser, pageQuerySchema, uuidSchema } from './validation.ts';

const scopeSchema = z.enum(['GLOBAL', 'REGION', 'ORGANIZATION']);

const listRulesQuerySchema = pageQuerySchema.extend({
  scope: scopeSchema.optional(),
  scopeValue: z.string().max(120).optional(),
});

const upsertRuleSchema = z.object({
  key: z.string().trim().min(1).max(120),
  value: z.union([z.boolean(), z.number().int().nonnegative()]),
  scope: scopeSchema,
  scopeValue: z.string().max(120).default(''),
});

const historyQuerySchema = pageQuerySchema.extend({
  ruleId: uuidSchema.optional(),
});

export function createRulesController(rules: RulesService) {
  const getEffective: RequestHandler = async (request, response) => {
    const user = getRequestUser(request);
    const values = await rules.getEffectiveRulesForUser(user.id);
    response.status(200).json({ values });
  };

  const listRules: RequestHandler = async (request, response) => {
    const query = listRulesQuerySchema.parse(request.query);
    const page = await rules.listRules(query.limit, query.cursor, {
      scope: query.scope,
      scopeValue: query.scopeValue,
    });
    response.status(200).json(page);
  };

  const upsertRule: RequestHandler = async (request, response) => {
    const user = getRequestUser(request);
    const body = upsertRuleSchema.parse(request.body);
    const rule = await rules.upsertRule({
      key: body.key,
      value: body.value,
      scope: body.scope,
      scopeValue: body.scopeValue,
      changedBy: user.id,
    });
    response.status(200).json(rule);
  };

  const listHistory: RequestHandler = async (request, response) => {
    const query = historyQuerySchema.parse(request.query);
    const page = await rules.listRuleHistory(query.limit, query.cursor, query.ruleId);
    response.status(200).json(page);
  };

  return { getEffective, listRules, upsertRule, listHistory };
}
