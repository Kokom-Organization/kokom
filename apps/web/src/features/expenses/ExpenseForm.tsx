import { useState, type FormEvent } from 'react';
import type { Expense, ExpenseInput, SplitInput } from './types.ts';
import { decimalUnits, money } from './money.ts';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';

export function ExpenseForm({
  members,
  userId,
  initial,
  onSave,
  onCancel,
}: {
  members: { id: string; name: string }[];
  userId: string;
  initial?: Expense;
  onSave: (input: ExpenseInput) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [description, setDescription] = useState(initial?.description ?? '');
  const [amount, setAmount] = useState(initial ? (initial.totalCents / 100).toFixed(2) : '');
  const [paidBy, setPaidBy] = useState(initial?.paidBy ?? userId);
  // Percentage inputs are not persisted by the backend; edit saved final shares as exact amounts.
  const [mode, setMode] = useState<SplitInput['splitMode']>(
    initial?.splitMode === 'PERCENTAGE' ? 'AMOUNT' : (initial?.splitMode ?? 'EQUAL'),
  );
  const [selected, setSelected] = useState(
    initial?.splits.map((s) => s.userId) ?? members.map((m) => m.id),
  );
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(
      initial?.splits.map((s) => [s.userId, (s.shareCents / 100).toFixed(2)]) ?? [],
    ),
  );
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const totalCents = decimalUnits(amount);
      if (!selected.length) throw new Error('Choose at least one participant.');
      let split: SplitInput;
      if (mode === 'EQUAL') split = { splitMode: mode, participantIds: selected };
      else if (mode === 'AMOUNT') {
        const shares = selected.map((userId) => ({
          userId,
          shareCents: decimalUnits(values[userId] ?? '', true),
        }));
        if (shares.reduce((n, s) => n + s.shareCents, 0) !== totalCents)
          throw new Error('Exact shares must add up to the expense total.');
        split = { splitMode: mode, shares };
      } else {
        const units = selected.map((userId) => ({
          userId,
          units: decimalUnits(values[userId] ?? '', true),
        }));
        if (units.some((p) => p.units > 10000) || units.reduce((n, p) => n + p.units, 0) !== 10000)
          throw new Error('Percentages must add up to 100.');
        split = {
          splitMode: mode,
          participants: units.map((p) => ({ userId: p.userId, percentage: p.units / 100 })),
        };
      }
      await onSave({ ...split, description: description.trim(), paidBy, totalCents });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="kg-card kg-form km-form"
      onSubmit={submit}
      aria-label={initial ? 'Edit expense' : 'New expense'}
    >
      <h2>{initial ? 'Edit expense' : 'Add expense'}</h2>
      <ErrorBanner error={error} />
      <fieldset disabled={busy}>
        <label>
          Description
          <input
            required
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className="km-columns">
          <label>
            Total amount
            <input
              required
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label>
            Paid by
            <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Split method
            <select
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as SplitInput['splitMode']);
                setValues({});
              }}
            >
              <option value="EQUAL">Equally</option>
              <option value="AMOUNT">Exact amounts</option>
              <option value="PERCENTAGE">Percentages</option>
            </select>
          </label>
        </div>
        {initial?.splitMode === 'PERCENTAGE' && (
          <p className="kg-muted">
            Original percentages are not stored. Saved shares are shown as exact amounts.
          </p>
        )}
        <h3>Participants</h3>
        {members.map((m) => (
          <div className="kg-row" key={m.id}>
            <label className="km-check">
              <input
                type="checkbox"
                checked={selected.includes(m.id)}
                onChange={(e) =>
                  setSelected((ids) =>
                    e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id),
                  )
                }
              />
              {m.name}
            </label>
            {mode !== 'EQUAL' && selected.includes(m.id) && (
              <label>
                {mode === 'AMOUNT' ? 'Share' : 'Percent'} for {m.name}
                <input
                  aria-label={`${mode === 'AMOUNT' ? 'Share' : 'Percent'} for ${m.name}`}
                  required
                  inputMode="decimal"
                  value={values[m.id] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [m.id]: e.target.value }))}
                />
              </label>
            )}
          </div>
        ))}
        {mode === 'EQUAL' && selected.length > 0 && Number(amount) > 0 && (
          <p className="kg-muted">
            About {money(Math.floor((Number(amount) * 100) / selected.length))} each; remaining
            cents are assigned consistently.
          </p>
        )}
        <div className="kg-row kg-mt">
          <button className="kg-btn kg-btn-primary" type="submit">
            {busy ? 'Saving…' : 'Save expense'}
          </button>
          <button className="kg-btn kg-btn-secondary" type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
