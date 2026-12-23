import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { IdentityErrorBanner } from '../components/IdentityErrorBanner.tsx';
import { useIdentityApi } from '../context.tsx';
import { RULE_KEYS } from '../dummy-data.ts';
import type { RuleScope } from '../types.ts';

export function AdminRulesPage() {
  const api = useIdentityApi();
  const queryClient = useQueryClient();
  const [scopeFilter, setScopeFilter] = useState<'ALL' | RuleScope>('ALL');
  const [key, setKey] = useState('group.maxSize');
  const [scope, setScope] = useState<RuleScope>('GLOBAL');
  const [scopeValue, setScopeValue] = useState('');
  const [boolValue, setBoolValue] = useState(true);
  const [numValue, setNumValue] = useState('20');
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);

  const isBooleanKey = key.startsWith('feature.');

  const rulesQuery = useQuery({
    queryKey: ['identity', 'admin', 'rules', scopeFilter],
    queryFn: () => api.listAdminRules(scopeFilter === 'ALL' ? undefined : { scope: scopeFilter }),
  });
  const historyQuery = useQuery({
    queryKey: ['identity', 'admin', 'rules', 'history'],
    queryFn: () => api.listRuleHistory(),
  });

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setSaveMsg(null);
    setSaveError(null);
    try {
      const value = isBooleanKey ? boolValue : Number(numValue);
      const saved = await api.upsertRule({
        key,
        value,
        scope,
        scopeValue: scope === 'GLOBAL' ? '' : scopeValue,
      });
      await queryClient.invalidateQueries({ queryKey: ['identity'] });
      setSaveMsg(`Saved ${saved.key} (${saved.scope}) = ${String(saved.value)}.`);
    } catch (err) {
      setSaveError(err);
    }
  }

  return (
    <section className="ki-page">
      <div className="ki-header-row">
        <div>
          <h1>Admin · Rule Editor</h1>
          <p className="ki-muted">
            Precedence: <strong>ORGANIZATION &gt; REGION &gt; GLOBAL</strong>. Changes apply without
            redeploying services.
          </p>
        </div>
        <div className="ki-field">
          <select
            aria-label="Filter by scope"
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value as 'ALL' | RuleScope)}
          >
            <option value="ALL">All scopes</option>
            <option value="GLOBAL">GLOBAL</option>
            <option value="REGION">REGION</option>
            <option value="ORGANIZATION">ORGANIZATION</option>
          </select>
        </div>
      </div>

      <IdentityErrorBanner error={rulesQuery.error || saveError} />
      {saveMsg && <div className="ki-success">{saveMsg}</div>}

      <form className="ki-card ki-form" onSubmit={handleSave}>
        <h2>Set Rule Value</h2>
        <div className="ki-grid-2">
          <div className="ki-field">
            <label htmlFor="ki-rule-key">Rule key</label>
            <select id="ki-rule-key" value={key} onChange={(e) => setKey(e.target.value)}>
              {RULE_KEYS.map((ruleKey) => (
                <option key={ruleKey} value={ruleKey}>
                  {ruleKey}
                </option>
              ))}
            </select>
          </div>
          <div className="ki-field">
            <label htmlFor="ki-rule-value">Value</label>
            {isBooleanKey ? (
              <select
                id="ki-rule-value"
                value={String(boolValue)}
                onChange={(e) => setBoolValue(e.target.value === 'true')}
              >
                <option value="true">true (enabled)</option>
                <option value="false">false (disabled)</option>
              </select>
            ) : (
              <input
                id="ki-rule-value"
                type="number"
                min={0}
                step={1}
                required
                value={numValue}
                onChange={(e) => setNumValue(e.target.value)}
              />
            )}
          </div>
          <div className="ki-field">
            <label htmlFor="ki-rule-scope">Scope</label>
            <select
              id="ki-rule-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as RuleScope)}
            >
              <option value="GLOBAL">GLOBAL</option>
              <option value="REGION">REGION</option>
              <option value="ORGANIZATION">ORGANIZATION</option>
            </select>
          </div>
          <div className="ki-field">
            <label htmlFor="ki-rule-scope-val">Scope value</label>
            <input
              id="ki-rule-scope-val"
              disabled={scope === 'GLOBAL'}
              required={scope !== 'GLOBAL'}
              value={scope === 'GLOBAL' ? '' : scopeValue}
              onChange={(e) => setScopeValue(e.target.value)}
              placeholder={scope === 'REGION' ? 'e.g. IN' : 'e.g. kokom'}
            />
          </div>
        </div>
        <div className="ki-actions">
          <button type="submit" className="ki-btn">
            Save rule
          </button>
        </div>
      </form>

      {rulesQuery.data && (
        <div className="ki-card ki-table-wrap">
          <h2>Configured Rules</h2>
          <table className="ki-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Scope</th>
                <th>Scope Value</th>
                <th>Value</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {rulesQuery.data.items.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    <code>{rule.key}</code>
                  </td>
                  <td>
                    <span className="ki-badge">{rule.scope}</span>
                  </td>
                  <td>{rule.scopeValue || '—'}</td>
                  <td>
                    <strong>{String(rule.value)}</strong>
                  </td>
                  <td>{new Date(rule.updatedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {historyQuery.data && (
        <div className="ki-card ki-table-wrap">
          <h2>Rule Change History</h2>
          <table className="ki-table">
            <thead>
              <tr>
                <th>Changed At</th>
                <th>Rule ID</th>
                <th>Old Value</th>
                <th>New Value</th>
                <th>Changed By</th>
              </tr>
            </thead>
            <tbody>
              {historyQuery.data.items.map((entry) => (
                <tr key={entry.id}>
                  <td>{new Date(entry.changedAt).toLocaleString()}</td>
                  <td>
                    <code>{entry.ruleId}</code>
                  </td>
                  <td>{entry.oldValue === null ? '—' : String(entry.oldValue)}</td>
                  <td>
                    <strong>{String(entry.newValue)}</strong>
                  </td>
                  <td>
                    <code>{entry.changedBy}</code>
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
