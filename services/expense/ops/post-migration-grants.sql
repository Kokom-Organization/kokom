-- Run as expense_migrator after each migration deployment.
\set ON_ERROR_STOP on
REVOKE ALL ON expense._prisma_migrations FROM expense_app, expense_backup;
REVOKE UPDATE ON expense.expense_revisions FROM expense_app;
GRANT DELETE ON expense.expense_splits TO expense_app;
