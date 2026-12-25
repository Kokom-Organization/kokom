import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

// This drill is intentionally fixed to the disposable acceptance database.
const target = `acceptance_restore_${Date.now()}`;
const command = (program, ...args) =>
  execFileSync(
    'docker',
    [
      'compose',
      '-p',
      'kokom-expense-acceptance',
      '-f',
      'services/expense/compose.acceptance.yml',
      'exec',
      '-T',
      'postgres',
      program,
      '-U',
      'acceptance',
      ...args,
    ],
    { encoding: 'utf8', timeout: 60000 },
  );
command(
  'pg_dump',
  '-d',
  'acceptance',
  '--format=custom',
  '--no-owner',
  '--no-acl',
  '--file=/tmp/acceptance-backup.dump',
);
command('createdb', target);
try {
  command(
    'pg_restore',
    '--exit-on-error',
    '--no-owner',
    '--no-acl',
    '-d',
    target,
    '/tmp/acceptance-backup.dump',
  );
  const query =
    'SELECT count(*), COALESCE(sum(total_cents), 0) FROM expense.expenses; SELECT count(*), COALESCE(sum(amount_cents), 0), count(idempotency_key) FROM expense.settlements; SELECT count(*), count(sent_at) FROM expense.notification_outbox; SELECT count(*) FROM "group".financial_members; SELECT count(*) FROM "group".expense_notification_receipts;';
  const expected = command('psql', '-d', 'acceptance', '-At', '-c', query);
  const actual = command('psql', '-d', target, '-At', '-c', query);
  assert.equal(actual, expected);
  console.log(
    'Acceptance backup restored into a fresh database; expense, membership history and event receipt counts match.',
  );
} finally {
  assert.match(target, /^acceptance_restore_\d+$/);
  command('dropdb', target);
}
