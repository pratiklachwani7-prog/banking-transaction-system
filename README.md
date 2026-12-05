# Transaction Integrity & Fraud Intelligence Platform

An educational Node.js/Express/Mongoose banking API using fictional data only. Verified capabilities include authentication, atomic idempotent transfers with a paired ledger, read-only reconciliation, owned history/statements and immutable financial audit. Secure audited account lifecycle is implemented and being published; compensating reversals follow under the approved plan. The new target extends through frontend, measured performance, justified asynchronous work and Docker; those later designs/plans still require approval and actual runtime evidence. CI/deployment remain outside this session.

## Run the verified tests first

Use Node.js 20.19+ (verified with 26.13.0). Install MongoDB locally; tests use a disposable single-node replica set and never load `.env`, connect to `MONGODB_URI`, or drop an existing database.

```powershell
cd Backend
rtk npm ci --ignore-scripts
# Set this only when mongod is installed elsewhere:
$env:MONGOMS_SYSTEM_BINARY = 'C:\Program Files\MongoDB\Server\8.3\bin\mongod.exe'
rtk npm test
rtk npm run check
rtk npm audit --omit=dev
```

Tests use MongoDB 8.3.4 on the verified Windows machine, an OS temporary directory, a random loopback port, and the `bank_integrity_test` database. The harness owns and stops its server; it does not use the existing MongoDB service. `test:unit` runs unit/regression/startup checks; `test:integration` runs isolated database/API suites. Test files run sequentially to reduce resource contention; financial tests still submit 100 concurrent requests inside their process.

## Run a fictional local simulation

Use a **new empty database** on a replica set. Standalone MongoDB cannot execute multi-document transfers. Never point bootstrap or development experiments at an existing database. No existing database was inspected or migrated during this implementation.

For a new local instance, create an empty `Backend/.sandbox-mongo` directory, start `mongod --dbpath .sandbox-mongo --replSet bankSimRs --port 27018 --bind_ip 127.0.0.1`, and initialize it once using `mongosh --port 27018 --eval 'rs.initiate({_id:"bankSimRs",members:[{_id:0,host:"127.0.0.1:27018"}]})'`. These are manual setup instructions; tests do not need this instance. MongoDB binaries and `mongosh` must be installed separately. Do not reuse an existing data directory.

Copy `Backend/.env.example` to `.env`, set a cryptographically random JWT secret of at least 32 bytes, and configure the new database URI. Generate a local secret with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`; keep it private and untracked. See [fictional issuer bootstrap](docs/bootstrap.md) for the explicit opt-in setup that creates the trusted system account. Bootstrap uses its separate explicit `FICTIONAL_BOOTSTRAP_URI`, never the application `.env`. Set the returned `SYSTEM_ACCOUNT_ID` in `.env`, then run `rtk npm start` from `Backend`.

Startup validates configuration and awaits database/index readiness before exposing port 3000. Public registration cannot grant system privileges. Public account creation always creates a zero-balance ordinary INR account. No automatic migration or repair is available; incompatible legacy records or old global idempotency indexes block financial writes.

## API and architecture

See [API contract](docs/api.md), [history/statements](docs/history.md), [architecture](docs/architecture.md), [database invariants](docs/database.md), [security boundaries](docs/security.md), [dependency remediation](docs/security-advisories.md), [reconciliation](docs/reconciliation.md), and [current verification](docs/verification/2026-12-05-milestones-4-11.md). The [learning guide](toLearn.md) explains implementation choices and interview topics. [Contribution investigation](docs/github-contributions.md) verifies author association and the existing merge. [HANDOVER.md](HANDOVER.md) records the precise continuation point; [ROADMAP.md](ROADMAP.md) distinguishes completed and proposed work.

```mermaid
flowchart LR
  Client --> Auth[JWT + persisted user/role]
  Auth --> API[Validated account/transfer API]
  API --> Session[MongoDB snapshot transaction]
  Session --> Claim[Actor + operation + idempotency key]
  Session --> Balances[Conditional debit + bounded credit]
  Session --> Pair[Immutable linked debit/credit]
  Admin[System operator] --> Recon[Read-only snapshot reconciliation]
  Claim --> Recon
  Balances --> Recon
  Pair --> Recon
```

This is backend functional verification, not a production-readiness claim. Single-node tests do not verify high availability. Authentication abuse controls, deployment TLS/secrets, backup/restore, operational database permissions, frontend, notifications and separately approved legacy migration remain future work.
