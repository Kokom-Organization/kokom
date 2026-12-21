import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSplitInput } from '../src/domain/parse-split-input.ts';

test('accepts each supported split shape', () => {
  const cases = [
    { splitMode: 'EQUAL', totalCents: 100, participantIds: ['alice'] },
    { splitMode: 'AMOUNT', totalCents: 100, shares: [{ userId: 'alice', shareCents: 100 }] },
    {
      splitMode: 'PERCENTAGE',
      totalCents: 100,
      participants: [{ userId: 'alice', percentage: 100 }],
    },
  ];
  for (const input of cases) assert.deepEqual(parseSplitInput(input), input);
});

test('rejects malformed values without accidental TypeErrors', () => {
  for (const value of [
    null,
    undefined,
    [],
    'hello',
    10,
    {},
    { splitMode: 'EQUAL', totalCents: '100', participantIds: ['alice'] },
    { splitMode: 'EQUAL', totalCents: 100 },
    { splitMode: 'EQUAL', totalCents: 100, participantIds: [123] },
    { splitMode: 'AMOUNT', totalCents: 100, shares: [null] },
    { splitMode: 'AMOUNT', totalCents: 100, shares: [{ userId: 'alice', shareCents: '100' }] },
    { splitMode: 'PERCENTAGE', totalCents: 100, participants: [null] },
    {
      splitMode: 'PERCENTAGE',
      totalCents: 100,
      participants: [{ userId: 'alice', percentage: '100' }],
    },
    { splitMode: 'OTHER', totalCents: 100 },
  ]) {
    assert.throws(
      () => parseSplitInput(value),
      (error) => error instanceof Error && !(error instanceof TypeError),
    );
  }
});

test('applies existing business validation after checking shape', () => {
  assert.throws(
    () =>
      parseSplitInput({
        splitMode: 'AMOUNT',
        totalCents: 100,
        shares: [{ userId: 'alice', shareCents: 99 }],
      }),
    /add up/,
  );
  assert.throws(
    () =>
      parseSplitInput({
        splitMode: 'EQUAL',
        totalCents: -100,
        participantIds: ['alice'],
      }),
    /positive/,
  );
});

test('returns independent data and discards extra fields', () => {
  const source = {
    splitMode: 'EQUAL',
    totalCents: 100,
    participantIds: ['alice'],
    admin: true,
  };
  const parsed = parseSplitInput(source);
  assert.equal('admin' in parsed, false);
  parsed.participantIds.push('bob');
  assert.deepEqual(source.participantIds, ['alice']);
});
