import { CACHE_KEYS, CACHE_TTL, CHANNELS } from '../cache/valkey.ts';
import type { IdentityCache } from '../cache/valkey.ts';
import { AppError } from '../http/errors.ts';
import type { IdentityRepository } from '../repositories/identity.repo.ts';
import {
  DEFAULT_GLOBAL_RULES,
  isValidRuleValue,
  RULE_KEYS,
  toRuleDto,
  toRuleHistoryDto,
} from '../types.ts';
import type { PageResult, RuleDto, RuleHistoryDto, RuleScope } from '../types.ts';

export type RulesUpdatedListener = (event: {
  key: string;
  scope: RuleScope;
  scopeValue: string;
  updatedAt: string;
}) => void;

const SCOPE_PRIORITY: Record<RuleScope, number> = {
  GLOBAL: 0,
  REGION: 1,
  ORGANIZATION: 2,
};

export interface RulesService {
  resolveEffectiveRules(
    region: string | null,
    organization: string | null,
  ): Promise<Record<string, unknown>>;
  getEffectiveRulesForUser(userId: string): Promise<Record<string, unknown>>;
  getEffectiveRulesEncoded(userId: string): Promise<Record<string, string>>;
  listRules(
    limit: number,
    cursor?: string,
    filter?: { scope?: RuleScope; scopeValue?: string },
  ): Promise<PageResult<RuleDto>>;
  upsertRule(input: {
    key: string;
    value: unknown;
    scope: RuleScope;
    scopeValue: string;
    changedBy: string;
  }): Promise<RuleDto>;
  listRuleHistory(
    limit: number,
    cursor?: string,
    ruleId?: string,
  ): Promise<PageResult<RuleHistoryDto>>;
  onRulesUpdated(listener: RulesUpdatedListener): () => void;
}

export function createRulesService(
  repo: IdentityRepository,
  cache: IdentityCache,
): RulesService {
  const listeners = new Set<RulesUpdatedListener>();

  async function resolveEffectiveRules(
    region: string | null,
    organization: string | null,
  ): Promise<Record<string, unknown>> {
    const cacheKey = CACHE_KEYS.effectiveRules(region, organization);
    const cached = await cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as Record<string, unknown>;
      } catch {
        // Ignore malformed cache entries and reload from PostgreSQL.
      }
    }

    const rows = await repo.listRulesForScopes(region, organization);
    const ordered = [...rows].sort((a, b) => SCOPE_PRIORITY[a.scope] - SCOPE_PRIORITY[b.scope]);
    const effective: Record<string, unknown> = { ...DEFAULT_GLOBAL_RULES };
    for (const rule of ordered) {
      effective[rule.key] = rule.value;
    }

    await cache.set(cacheKey, JSON.stringify(effective), CACHE_TTL.rulesSeconds);
    return effective;
  }

  return {
    resolveEffectiveRules,
    async getEffectiveRulesForUser(userId) {
      const user = await repo.findUserById(userId);
      if (!user) throw new AppError('NOT_FOUND', 'User not found');
      return resolveEffectiveRules(user.region, user.organization);
    },
    async getEffectiveRulesEncoded(userId) {
      // Matches proto contract and services/expense/src/integrations/access.ts:
      // map<string, string> where each value is JSON-encoded (e.g. 'true', '20').
      const user = await repo.findUserById(userId);
      const values = user
        ? await resolveEffectiveRules(user.region, user.organization)
        : await resolveEffectiveRules(null, null);
      const encoded: Record<string, string> = {};
      for (const [key, value] of Object.entries(values)) {
        encoded[key] = JSON.stringify(value);
      }
      return encoded;
    },
    async listRules(limit, cursor, filter) {
      const page = await repo.listRules(limit, cursor, filter);
      return { items: page.items.map(toRuleDto), nextCursor: page.nextCursor };
    },
    async upsertRule(input) {
      if (!RULE_KEYS.has(input.key)) {
        throw new AppError('VALIDATION_FAILED', `Unknown rule key: ${input.key}`);
      }
      if (!isValidRuleValue(input.key, input.value)) {
        throw new AppError('VALIDATION_FAILED', `Invalid value for rule ${input.key}`);
      }
      const normalizedScopeValue = input.scope === 'GLOBAL' ? '' : input.scopeValue.trim();
      if (input.scope !== 'GLOBAL' && !normalizedScopeValue) {
        throw new AppError(
          'VALIDATION_FAILED',
          `scopeValue is required for ${input.scope} scope`,
        );
      }

      const { rule } = await repo.upsertRuleWithHistory({
        key: input.key,
        value: input.value,
        scope: input.scope,
        scopeValue: normalizedScopeValue,
        changedBy: input.changedBy,
      });

      const event = {
        key: rule.key,
        scope: rule.scope,
        scopeValue: rule.scopeValue,
        updatedAt: rule.updatedAt.toISOString(),
      };
      await cache.delByPrefix('rules:eff:');
      await cache.publish(CHANNELS.rulesUpdated, JSON.stringify(event));
      for (const listener of listeners) {
        try {
          listener(event);
        } catch {
          // Listener errors must not fail the committed rule write.
        }
      }
      return toRuleDto(rule);
    },
    async listRuleHistory(limit, cursor, ruleId) {
      const page = await repo.listRuleHistory(limit, cursor, ruleId);
      return { items: page.items.map(toRuleHistoryDto), nextCursor: page.nextCursor };
    },
    onRulesUpdated(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
