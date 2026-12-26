import { useState, type FormEvent } from 'react';
import { GroupApiError } from '../groups/types.ts';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { useExpenseApi } from './context.tsx';
import { decimalUnits, money } from './money.ts';
import type { SettlementInput } from './types.ts';

type Pending = { key: string; input: SettlementInput };
export function SettlementForm({
  groupId,
  userId,
  members,
  writable,
  onSaved,
}: {
  groupId: string;
  userId: string;
  members: { id: string; name: string }[];
  writable: boolean;
  onSaved: () => Promise<void>;
}) {
  const api = useExpenseApi();
  const storageKey = `kokom.payment:${groupId}:${userId}`;
  const [pending, setPending] = useState<Pending | null>(() => {
    try {
      const p = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
      return p &&
        typeof p.key === 'string' &&
        typeof p.input?.toUser === 'string' &&
        Number.isSafeInteger(p.input?.amountCents)
        ? p
        : null;
    } catch {
      return null;
    }
  });
  const [toUser, setToUser] = useState(pending?.input.toUser ?? '');
  const [amount, setAmount] = useState(pending ? (pending.input.amountCents / 100).toFixed(2) : '');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage('');
    try {
      const payment = pending ?? {
        key: crypto.randomUUID(),
        input: { toUser, amountCents: decimalUnits(amount) },
      };
      if (!payment.input.toUser || payment.input.toUser === userId)
        throw new Error('Choose another member.');
      // Keep the same key and frozen payload across ambiguous failures and page reloads.
      sessionStorage.setItem(storageKey, JSON.stringify(payment));
      setPending(payment);
      try {
        await api.settle(groupId, payment.input, payment.key);
      } catch (e) {
        if (
          e instanceof GroupApiError &&
          e.status >= 400 &&
          e.status < 500 &&
          ![408, 429].includes(e.status)
        ) {
          sessionStorage.removeItem(storageKey);
          setPending(null);
        }
        throw e;
      }
      sessionStorage.removeItem(storageKey);
      setPending(null);
      setAmount('');
      setToUser('');
      setMessage(`Payment of ${money(payment.input.amountCents)} recorded.`);
      await onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="kg-card km-form" onSubmit={submit}>
      <h2>Record a payment you made</h2>
      <p className="kg-muted">
        This records your repayment to another member. It does not transfer money.
      </p>
      <ErrorBanner error={error} />
      {message && (
        <p role="status" className="kg-alert kg-alert-success">
          {message}
        </p>
      )}
      {pending && (
        <p className="kg-alert kg-alert-warn">
          A payment is awaiting confirmation. Retry these same details to avoid recording it twice.
        </p>
      )}
      <fieldset disabled={!writable || busy || Boolean(pending)}>
        <div className="km-columns">
          <label>
            Paid to
            <select required value={toUser} onChange={(e) => setToUser(e.target.value)}>
              <option value="">Choose a member</option>
              {members
                .filter((m) => m.id !== userId)
                .map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Payment amount
            <input
              required
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
        </div>
      </fieldset>
      <button className="kg-btn kg-btn-primary" disabled={!writable || busy} type="submit">
        {busy ? 'Recording…' : pending ? 'Retry payment' : 'Record payment'}
      </button>
    </form>
  );
}
