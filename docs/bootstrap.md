# Trusted fictional issuer bootstrap

Public registration cannot grant system privileges. An operator can initialize a **new, empty fictional database** using `Backend/scripts/bootstrap-fictional.js`. This is a trusted local CLI, never an HTTP endpoint. It creates exactly one fictional issuer (`issuer@example.test`) and its designated system account with zero paise, atomically. It issues no funds and writes no financial ledger entries.

Use a transaction-capable MongoDB replica set and a new database name ending `_simulation_v2`. Set these environment variables in your shell:

- `FICTIONAL_BOOTSTRAP=YES` explicitly opts in.
- `FICTIONAL_BOOTSTRAP_URI` identifies that dedicated database, including its replica-set options. This separate variable prevents accidental reuse of application configuration.
- `FICTIONAL_ISSUER_PASSWORD` supplies a fictional password of at least 12 characters, at most 72 UTF-8 bytes. Provide it privately; do not commit or include it in shell transcripts.

From `Backend`, run `node scripts/bootstrap-fictional.js`. The script never loads `.env` and never reads `MONGODB_URI`. Configuration is checked before connection. It initializes required indexes and refuses to create records if any users, accounts, financial transactions or ledger entries exist. It does not migrate, delete or repair records; index creation is an intended startup operation. Concurrent identical initialization is constrained by the issuer's unique email index.

Successful output contains only `accountId` and the fictional issuer's email. Configure the application's `SYSTEM_ACCOUNT_ID` with that returned account ID and `MONGODB_URI` with this new database URI. Configure a random JWT secret of at least 32 bytes. Login through `/api/auth/login` with the fictional issuer's email/password to obtain its system session, and use the initial-funds endpoint to issue fictional funds with paired ledger entries. Ordinary customers register through the public API and create ordinary accounts.

The CLI has not been run against the user's development or existing database. Integration tests call the trusted initialization function only on a disposable local replica set, check hashing/role/account ownership and zero balance, and verify occupied databases remain unchanged. Direct database access and running the CLI are trusted operator capabilities; public API clients cannot invoke initialization.
