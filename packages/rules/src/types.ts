export interface RuleValues {
  'registration.minAge': number;
  'registration.maxAge': number;
  'group.join.minAge': number;
  'group.join.maxAge': number;
  'group.minSize': number;
  'group.maxSize': number;
  'feature.location': boolean;
  'feature.calls': boolean;
  'feature.images': boolean;
  'feature.expenses': boolean;
  'feature.events': boolean;
  'media.maxImageBytes': number;
  'media.maxGroupStorageBytes': number;
  'call.maxParticipants': number;
  'call.maxDurationMinutes': number;
}

export type RuleKey = keyof RuleValues;

export type FeatureKey = Extract<RuleKey, `feature.${string}`>;

export interface RuleUser {
  id: string;
  role?: string;
  region?: string | null;
  organization?: string | null;
}

export type RulesErrorCode = 'UNAUTHORIZED' | 'FEATURE_DISABLED' | 'INTERNAL';

export class RulesError extends Error {
  readonly code: RulesErrorCode;
  readonly status: number;

  constructor(code: RulesErrorCode, message: string) {
    super(message);
    this.name = 'RulesError';
    this.code = code;
    this.status = code === 'UNAUTHORIZED' ? 401 : code === 'FEATURE_DISABLED' ? 403 : 500;
  }
}

export const RULES_CACHE_TTL_SECONDS = 600; // 10 minutes
export const RULES_UPDATED_CHANNEL = 'rules.updated';

const RULE_KIND: Record<RuleKey, 'boolean' | 'integer'> = {
  'registration.minAge': 'integer',
  'registration.maxAge': 'integer',
  'group.join.minAge': 'integer',
  'group.join.maxAge': 'integer',
  'group.minSize': 'integer',
  'group.maxSize': 'integer',
  'feature.location': 'boolean',
  'feature.calls': 'boolean',
  'feature.images': 'boolean',
  'feature.expenses': 'boolean',
  'feature.events': 'boolean',
  'media.maxImageBytes': 'integer',
  'media.maxGroupStorageBytes': 'integer',
  'call.maxParticipants': 'integer',
  'call.maxDurationMinutes': 'integer',
};

export function effectiveRulesCacheKey(
  region?: string | null,
  organization?: string | null,
): string {
  return `rules:eff:${region ?? ''}:${organization ?? ''}`;
}

export function isValidRuleValue<K extends RuleKey>(
  key: K,
  value: unknown,
): value is RuleValues[K] {
  const kind = RULE_KIND[key];
  if (kind === 'boolean') return typeof value === 'boolean';
  if (kind === 'integer') return typeof value === 'number' && Number.isInteger(value) && value >= 0;
  return false;
}
