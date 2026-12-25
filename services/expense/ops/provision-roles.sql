-- Run once as a database administrator before the first production migration.
-- Supply passwords with psql variables, through your secret manager; never commit them.
-- Existing production schemas need a separately reviewed ownership transfer.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE expense_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'migrator_password';
CREATE ROLE expense_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
CREATE ROLE expense_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'backup_password';
CREATE SCHEMA expense AUTHORIZATION expense_migrator;
REVOKE ALL ON SCHEMA expense FROM PUBLIC;
GRANT USAGE ON SCHEMA expense TO expense_app, expense_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE expense_migrator IN SCHEMA expense
  GRANT SELECT, INSERT, UPDATE ON TABLES TO expense_app;
ALTER DEFAULT PRIVILEGES FOR ROLE expense_migrator IN SCHEMA expense
  GRANT SELECT ON TABLES TO expense_backup;
COMMIT;
-- After deploying migrations as expense_migrator, grant only the deletion used by PATCH:
-- GRANT DELETE ON expense.expense_splits TO expense_app;
