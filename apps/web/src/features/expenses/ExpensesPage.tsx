import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useGroupApi } from '../groups/context.tsx';
import { useIdentityApi } from '../identity/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { useExpenseApi } from './context.tsx';
import { ExpenseForm } from './ExpenseForm.tsx';
import { SettlementForm } from './SettlementForm.tsx';
import { money } from './money.ts';
import type { Expense } from './types.ts';

export function ExpensesPage({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { id = '' } = useParams();
  const api = useExpenseApi(),
    groups = useGroupApi(),
    identity = useIdentityApi(),
    client = useQueryClient();
  const userId = groups.getCurrentUser().id;
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [detailId, setDetailId] = useState<string | null>(params.get('expense'));
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const key = ['expenses', id, userId];
  const list = useInfiniteQuery({
    queryKey: [...key, 'list'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.list(id, pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const balances = useQuery({ queryKey: [...key, 'balances'], queryFn: () => api.balances(id) });
  const suggestions = useQuery({
    queryKey: [...key, 'suggestions'],
    queryFn: () => api.suggestions(id),
  });
  const payments = useInfiniteQuery({
    queryKey: [...key, 'settlements'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.settlements(id, pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const detail = useQuery({
    queryKey: [...key, 'detail', detailId],
    queryFn: () => api.get(detailId!),
    enabled: Boolean(detailId),
  });
  const group = useQuery({
    queryKey: ['group', id, userId],
    queryFn: () => groups.getGroup(id),
    retry: false,
    // The profile wrapper already attempted this read. Former members can read
    // finances, but retrying its denied profile on each mount loops the wrapper.
    retryOnMount: false,
  });
  const members = useQuery({
    queryKey: ['expense-members', id, userId],
    queryFn: async () => {
      const all = [];
      let cursor: string | undefined;
      do {
        const page = await groups.listMembers(id, cursor, 100);
        all.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return all.map((m) => ({ id: m.userId, name: groups.getUserName(m.userId) }));
    },
    retry: false,
  });
  const rules = useQuery({
    queryKey: ['identity', 'rules', 'effective'],
    queryFn: () => identity.getEffectiveRules(),
  });
  const writable = Boolean(
    group.data &&
      !group.data.disbandedAt &&
      members.data?.some((m) => m.id === userId) &&
      rules.data?.['feature.expenses'] === true,
  );
  const name = (id: string) => groups.getUserName(id);
  async function changed() {
    await client.invalidateQueries({ queryKey: key });
  }
  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      await api.remove(deleting);
      setDeleting(null);
      setDetailId(null);
      await changed();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="kg-page km-page ws-expense-page">
      {!embedded && <Link to={`/groups/${id}`}>← Group dashboard</Link>}
      <div className="kg-row-between">
        <div>
          {!embedded && <p className="km-eyebrow">{group.data?.name ?? 'Group finances'}</p>}
          {embedded ? <h2>Expenses &amp; balances</h2> : <h1>Expenses &amp; balances</h1>}
          <p className="kg-muted">
            Amounts use the group’s agreed currency. Recording a settlement tracks a payment you
            have already made.
          </p>
        </div>
        <button
          className="kg-btn kg-btn-primary"
          disabled={!writable || editing !== null}
          onClick={() => (embedded ? navigate(`/groups/${id}?attach=expense`) : setEditing('new'))}
        >
          Add expense
        </button>
      </div>
      {!writable && (
        <p className="kg-alert kg-alert-warn">
          Adding expenses and payments requires active membership, an active group and enabled
          expenses. Financial history remains available to eligible former members.
        </p>
      )}
      <ErrorBanner
        error={
          error ??
          list.error ??
          balances.error ??
          suggestions.error ??
          payments.error ??
          rules.error
        }
      />
      {editing && (
        <ExpenseForm
          key={typeof editing === 'string' ? 'new' : editing.id}
          members={members.data ?? []}
          userId={userId}
          initial={editing === 'new' ? undefined : editing}
          onCancel={() => setEditing(null)}
          onSave={async (input) => {
            if (editing === 'new') await api.create(id, input);
            else await api.update(editing.id, input);
            setEditing(null);
            await changed();
          }}
        />
      )}
      <div className="km-columns">
        <div className="kg-card">
          <h2>Balances</h2>
          {balances.isPending && <p role="status">Loading balances…</p>}
          {balances.data?.items.length === 0 && <p>No outstanding balances yet.</p>}
          {balances.data?.items.map((b) => (
            <div className="kg-row-between km-ledger-row" key={b.userId}>
              <span>{name(b.userId)}</span>
              <strong>
                {b.balanceCents < 0 ? 'Owes ' : b.balanceCents > 0 ? 'Receives ' : 'Settled '}
                {money(Math.abs(b.balanceCents))}
              </strong>
            </div>
          ))}
        </div>
        <div className="kg-card">
          <h2>Suggested repayments</h2>
          {suggestions.data?.items.length === 0 && <p>Everyone is settled up.</p>}
          {suggestions.data?.items.map((s, i) => (
            <p key={i}>
              {name(s.fromUser)} → {name(s.toUser)}: <strong>{money(s.amountCents)}</strong>
            </p>
          ))}
          <p className="kg-muted">Suggestions do not record or send money.</p>
        </div>
      </div>
      <div className="kg-card">
        <h2>Expense history</h2>
        {list.isPending && <p role="status">Loading expenses…</p>}
        {list.data?.pages[0].items.length === 0 && (
          <p>No expenses yet. Add the first shared purchase.</p>
        )}
        {list.data?.pages
          .flatMap((p) => p.items)
          .map((e) => (
            <article className="km-ledger-row" key={e.id}>
              <div className="kg-row-between">
                <div>
                  <h3>{e.description}</h3>
                  <p className="kg-muted">
                    {name(e.paidBy)} paid · {new Date(e.createdAt).toLocaleDateString()} ·{' '}
                    {e.splitMode.toLowerCase()}
                  </p>
                </div>
                <strong>{money(e.totalCents)}</strong>
              </div>
              <div className="kg-row">
                <button
                  className="kg-btn kg-btn-secondary"
                  onClick={() => setDetailId(detailId === e.id ? null : e.id)}
                >
                  View shares & history
                </button>
                <button
                  className="kg-btn kg-btn-secondary"
                  disabled={!writable}
                  onClick={() => setEditing(e)}
                >
                  Edit
                </button>
                <button
                  className="kg-btn kg-btn-danger"
                  disabled={!writable}
                  onClick={() => setDeleting(e.id)}
                >
                  Delete
                </button>
              </div>
              {detailId === e.id && (
                <div className="kg-mt">
                  <ErrorBanner error={detail.error} />
                  {detail.isPending ? (
                    <p role="status">Loading details…</p>
                  ) : (
                    detail.data && (
                      <>
                        <h4>Saved shares</h4>
                        {detail.data.splits.map((s) => (
                          <p key={s.userId}>
                            {name(s.userId)}: {money(s.shareCents)}
                          </p>
                        ))}
                        <h4>Previous versions</h4>
                        {!detail.data.revisions?.length && <p>No edits recorded.</p>}
                        {detail.data.revisions?.map((r) => (
                          <details key={r.id}>
                            <summary>
                              {new Date(r.createdAt).toLocaleString()} · {r.snapshot.description} ·{' '}
                              {money(r.snapshot.totalCents)}
                            </summary>
                            <p>Paid by {name(r.snapshot.paidBy)}</p>
                            {r.snapshot.splits?.map((s) => (
                              <p key={s.userId}>
                                {name(s.userId)}: {money(s.shareCents)}
                              </p>
                            ))}
                          </details>
                        ))}
                      </>
                    )
                  )}
                </div>
              )}
            </article>
          ))}
        {list.hasNextPage && (
          <button
            className="kg-btn kg-btn-secondary"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Load more expenses
          </button>
        )}
      </div>
      {deleting && (
        <div role="alertdialog" aria-label="Delete expense" className="kg-card">
          <p>Delete this expense? Its audit history is retained and balances will change.</p>
          <div className="kg-row">
            <button className="kg-btn kg-btn-danger" disabled={busy} onClick={() => void remove()}>
              Confirm delete
            </button>
            <button
              className="kg-btn kg-btn-secondary"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      <SettlementForm
        key={`${id}:${userId}`}
        groupId={id}
        userId={userId}
        members={members.data ?? []}
        writable={writable}
        onSaved={changed}
      />
      <div className="kg-card">
        <h2>Recorded payments</h2>
        {payments.data?.pages[0].items.length === 0 && <p>No payments recorded.</p>}
        {payments.data?.pages
          .flatMap((p) => p.items)
          .map((s) => (
            <p key={s.id}>
              {name(s.fromUser)} → {name(s.toUser)} · <strong>{money(s.amountCents)}</strong> ·{' '}
              {new Date(s.createdAt).toLocaleString()}
            </p>
          ))}
        {payments.hasNextPage && (
          <button
            className="kg-btn kg-btn-secondary"
            disabled={payments.isFetchingNextPage}
            onClick={() => void payments.fetchNextPage()}
          >
            Load more payments
          </button>
        )}
      </div>
    </section>
  );
}
