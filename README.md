# Transaction Integrity & Fraud Intelligence Platform

An educational banking simulation using fictional data only. It includes authentication, atomic idempotent integer-paise transfers, paired immutable ledger, reconciliation, owned history/exact statements, financial audit, secure account lifecycle, compensating reversals and an integrated React/TypeScript frontend. Milestones1–12 are implemented and verified locally, with hosted CI passing; manual image delivery awaits normal reviewed workflow registration on main. Milestone13 observability is approved and under integration. Cloud/ML and public production deployment remain excluded.

## Run the verified tests first

For the complete containerized application, follow [Docker launch/bootstrap/test commands](docs/docker.md). From the repository root in PowerShell:

```powershell
$env:JWT_SECRET = rtk proxy node -e "process.stdout.write(require('crypto').randomBytes(48).toString('hex'))"
rtk docker compose --env-file docker/compose.env.example config --quiet
rtk docker compose --env-file docker/compose.env.example up -d --build --wait
```

Open http://127.0.0.1:8080. Keep the generated secret private for subsequent recreates. Ordinary registration works immediately; the runbook's separate explicit empty-database issuer bootstrap enables fictional funding/admin workflows. Never reuse an existing database directory. [Consolidated actual acceptance](docs/verification/2026-12-06-milestones-1-10.md) includes127/127 backend and9/9 native Redis container tests plus the complete Compose workflow. Local test fixtures were stopped and their volumes retained.

The approved [CI/CD pipeline](docs/ci-cd.md) adds frontend/backend correctness, policy/secret checks, isolated container/browser acceptance and manually gated verified-image delivery. Its [dated verification](docs/verification/2026-12-06-milestones-1-11.md) distinguishes local checks from actual hosted Actions/GHCR publication; workflow YAML alone is not completion.

Use Node26 for the complete toolchain (host26.13.0 and container26.14.0 verified); package engine ranges are authoritative. Install MongoDB locally; tests use a disposable single-node replica set and never load `.env`, connect to `MONGODB_URI`, or drop an existing database.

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

## Local frontend

The [local Kubernetes runbook](docs/kubernetes.md) covers the existing isolated kind cluster, private context, loopback frontend access and retained fixtures. [Actual Kubernetes acceptance](docs/verification/2026-12-06-kubernetes.md) includes multi-replica financial races, scaling, pod recovery,145 staged tests and the same-node cold restart. Do not repeat bootstrap or financial workflows in a completed fixture; use `scripts/k8s/verify-existing.js` for read-only certification.

Milestone12 is published as `e315a7cb07ca61f7327e4e61ab9d1d6f4c8dc22c` and remote matched. [Milestone13 observability](docs/observability.md) is implemented in the working tree: protected private metrics, structured privacy-safe logs, operational financial acknowledgements, bounded read-only reconciliation and queue collectors, and provisioned monitoring. Targeted application tests and [actual pinned-image promtool checks](docs/verification/2026-12-06-monitoring-tools.md) pass. Actual cluster scrapes, dashboard screenshots, alert transitions, failure recovery and final publication remain pending; monitoring is not yet certified complete.

The React/TypeScript client is in `Frontend/`. Use Node26 (verified26.13.0; frontend toolchain supports22.13/24/26+), start the backend against your **new fictional replica-set database** as described above, and set `APP_ORIGIN=http://127.0.0.1:5173` in the private backend environment. Then:

```powershell
cd Frontend
rtk npm ci --ignore-scripts
rtk npm run dev
```

Open `http://127.0.0.1:5173`. Relative `/api` traffic proxies to backend `127.0.0.1:3000`; browser auth uses HttpOnly cookies, with no bearer-token storage. Ordinary users register normally. The trusted fictional issuer logs in through the same form after explicit bootstrap; no issuer credentials are built into the frontend. See [frontend workflows/testing](docs/frontend.md).

Frontend checks: `rtk npm test`, `rtk npm run lint`, `rtk npm run typecheck`, `rtk npm run format:check`, `rtk npm run build`, `rtk npm run test:e2e`. Browser tests start an owned disposable replica set and a built same-origin application on4173, generate an ephemeral test password in memory and use installed Edge. Never substitute the developer database. Screenshots under `Frontend/artifacts/` are generated/ignored, not hardcoded financial data.

## API and architecture references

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

See [measured performance](docs/performance.md) for actual before/after results and [Redis/workers](docs/workers.md) for durable financial outbox, idempotent in-app receipts, authentication limits and real Redis outage recovery. Native development disables Redis admission by default; enabling `AUTH_RATE_LIMIT_MODE=redis` requires a private `REDIS_URL`. Production defaults to configured Redis enforcement and fails closed if unavailable. Relay and notification worker processes use the same server-side Mongo/Redis environment (`rtk npm run worker:relay`, `rtk npm run worker:notifications` from Backend).

This is fictional local functional verification, not production readiness or high availability. Deployment TLS/secrets, backup/restore, operational database permissions and separately approved legacy migration remain future work. Milestone11 CI/CD is approved separately; no production deployment or Kubernetes is included.
