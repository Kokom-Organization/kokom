# @kokom/rules

Shared effective-rules client, Valkey cache, `rules.updated` pub/sub listener, and `requireFeature(key)` middleware for Kokom services.

## Exports

- `createRulesClient(options)` → `{ get, getAll, requireFeature, invalidate, startSubscriber, close }`
- `configureRulesClient(options)`, `rules.get(user, key)`, `requireFeature(key)`
- Types & helpers: `RuleValues`, `RuleKey`, `FeatureKey`, `RuleUser`, `RulesError`, `effectiveRulesCacheKey`, `isValidRuleValue`, `RULES_UPDATED_CHANNEL`

## Behavior

- Fetches effective rules via `kokom.identity.v1.IdentityService/GetEffectiveRules` (forwarding `authorization` metadata with a 2-second deadline).
- Caches per scope under `rules:eff:{region}:{organization}` (10-minute TTL) in memory + Valkey.
- `startSubscriber()` subscribes to Valkey channel `rules.updated` and drops cached entries immediately when Identity updates a rule.
- **Fail closed:** missing, malformed, or unreachable rules throw `RulesError('INTERNAL')` (HTTP `500`); confirmed `false` feature switches throw `RulesError('FEATURE_DISABLED')` (HTTP `403`).
