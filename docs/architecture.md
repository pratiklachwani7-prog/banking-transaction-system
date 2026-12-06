# Banking backend architecture and decisions

## Current orchestration and observer architecture — 2026-12-06

Milestone12 is verified and published as `e315a7cb07ca61f7327e4e61ab9d1d6f4c8dc22c`. The existing separately owned single-node kind namespace runs two API/two worker replicas, one relay/frontend and retained Mongo replica-set/Redis storage. [Kubernetes](kubernetes.md) describes actual acceptance and its single-node limitations. Earlier CI-only descriptions below are historical boundaries, not a current Kubernetes exclusion.

Milestone13 implementation adds isolated per-process registries and private authenticated metrics listeners, privacy-safe JSON logs and finite HTTP labels. Financial acknowledgement observation occurs after the final transaction/replay outcome; it is never an external side effect inside a retryable database callback. Process counters are operational evidence, not ledger certificates. A single relay schedules bounded read-only reconciliation outside scrape callbacks with overlap prevention; stale/failed results are unknown. Only the relay exports shared outbox/queue snapshots, avoiding duplicate global counts across workers.

Prometheus discovers each API/worker pod through headless role Services. Four provisioned Grafana dashboards query actual series; namespaced kube-state-metrics supplies declared Kubernetes state without financial access. Pinned-image promtool checks passed, but cluster scrape/dashboard/alert and failure recovery acceptance remain pending. [Source review](verification/2026-12-06-observability-review.md) records the strict asynchronous observer failure regression and financial verification.

## Context and current implementation

The fictional banking simulation retains one authoritative Express/Mongoose application and MongoDB replica set. Customers authenticate, manage owned resources and transfer fictional integer paise. A persisted system role issues fictional funds and reads administrative diagnostics. Milestones 7–10 add the React frontend, isolated measurements, Redis authentication admission and background receipt delivery, and a local Compose topology. The API, relay and worker share the same data/domain ownership; separate processes do not introduce microservices or a distributed saga. No CI/CD or deployment is included.

```mermaid
flowchart LR
  Customer --> Auth[JWT / current persisted user]
  Operator[System operator] --> Auth
  Auth --> API[Validated owner / role routes]
  API --> Read[History + bounded snapshot statements]
  API --> Money[Atomic financial command service]
  Money --> DB[(MongoDB replica set)]
  Money --> Audit[Append-only financial audit]
  DB --> Pair[Paired immutable ledger]
  Read --> DB
  API --> Recon[Read-only snapshot reconciliation]
  Recon --> DB
```

History/audit, lifecycle and compensating reversal acceptance are recorded in their dated reports. Milestones 7–10 design/plan approval is satisfied. Frontend acceptance passed 14 unit/component tests and the latest actual Edge rerun passed 2/2 in 15.3 seconds. The integrated host backend passed 125/125 tests, including four container-configuration checks; the separate real Redis suite passed 6/6 in about 15.14 seconds. Images have actually built; complete Compose runtime/persistence acceptance is still underway. Performance measurements and subsequent runtime/review results belong in [performance](performance.md), [workers](workers.md), [Docker](docker.md) and current verification reports. Configuration checks are not container workflow tests.

## Browser, background work and local topology

```mermaid
flowchart LR
  Browser[React browser UI] -->|same-origin cookie API| Web[Static frontend / API proxy]
  Web --> API[Express API]
  API -->|atomic money + audit + outbox| Mongo[(MongoDB bankRs)]
  API -->|bounded auth counters only| Redis[(Redis)]
  Relay[Outbox relay] -->|conditional lease| Mongo
  Relay -->|eventId only| Redis
  Redis -->|BullMQ repeated delivery possible| Worker[Receipt worker]
  Worker -->|unique receipt + completion transaction| Mongo
```

The browser stores no bearer token and restores current identity through `/api/auth/me`. It parses rupee input into exact integer paise, reviews writes before confirmation and retains a stable key for uncertain retries of the current intent. Pending keys are in component memory, not durable cross-reload recovery. Resource cleanup prevents stale responses replacing newer account views. See [frontend](frontend.md).

Mongo remains authoritative for balances, sessions/roles, financial idempotency, journals and audit. Outbox/notification collections and indexes initialize outside the financial transaction callback; durable intent is appended after audit and before commit inside that transaction, with no external call in the callback. The relay publishes a stable event ID to `financial-notifications`; Mongo notification uniqueness and transactional completion protect repeated worker delivery. Recipient notification/system job routes are mounted and passed actual-app tests. Redis authentication limits use HMAC-derived identity/IP keys and one atomic Lua update, with explicit disabled mode or fail-closed configured Redis behavior. Startup initializes the configured limiter before listening; shutdown drains HTTP before closing Redis/Mongo. No balance cache or financial queue worker is introduced. See [worker contracts and acceptance](workers.md).

The local Compose network keeps API/Mongo/Redis private behind the loopback frontend port. A one-shot replica-set initializer waits for writable-primary state. Mongo data/config and Redis AOF use retained named volumes; API/relay/worker run from one backend image with different commands. Health checks, bounded resources and restart/graceful-stop settings describe a local developer topology, not high availability or production deployment. The isolated container test profile must not use the persistent developer database. Actual build/run/persistence evidence and non-destructive launch commands belong in [Docker](docker.md).

## Compensating recovery

```mermaid
sequenceDiagram
  participant O as Persisted system operator
  participant S as Financial command service
  participant M as MongoDB session
  O->>S: originalId + reason + stable key
  S->>M: authorize + prior-key replay lookup
  S->>M: validate immutable original and exact pair
  S->>M: unique reversal claim + conditional inverse balances
  S->>M: inverse DEBIT/CREDIT + system audit
  S->>M: commit all or abort all
  S-->>O: same committed compensation identity
```

Original status/history are never rewritten. Only full ordinary transfers qualify, accounts must remain active, and the original recipient must have enough funds. The original-reference partial unique index admits one reversal. Reconciliation uses exact lineage and authorizing audit in the same snapshot, retaining the ordinary transfer ownership rule separately. This is business compensation, not deletion or a distributed saga. See [reversal policy](reversals.md).

## Lifecycle state and command concurrency

```mermaid
stateDiagram-v2
  [*] --> ACTIVE: create ordinary zero account
  ACTIVE --> FROZEN: persisted system role + reason
  FROZEN --> ACTIVE: persisted system role + reason
  ACTIVE --> CLOSED: owner/system + balance zero
  CLOSED --> [*]
```

`account-lifecycle.service.js` owns allowlisted state/settings commands. The unique audit command identity covers actor/operation/key, with payload fingerprint separate. After authorization, a committed identical command replays before current state/revision checks. A new command conditionally matches state and expected revision (absent means initial0), increments revision and commits the audit/result in the same snapshot transaction. Financial writes touch those same account documents, forcing conflicts/retry rather than bypassing a committed freeze or closure. System accounts are protected and CLOSED is terminal. [Lifecycle contract](lifecycle.md) records exact inputs, errors and real-session race/rollback/lost-acknowledgement tests.

## Financial and read models

```mermaid
erDiagram
  USER ||--o{ ACCOUNT : owns
  ACCOUNT ||--o{ TRANSACTION : sends_or_receives
  TRANSACTION ||--|{ LEDGER : links
  ACCOUNT ||--o{ LEDGER : receives_entries
  TRANSACTION ||--o| AUDIT : prospectively_records
  USER ||--o{ AUDIT : acts
```

Every financial command commits one transaction, conditional debit, bounded credit, two equal linked ledger entries and one prospective audit event in a MongoDB session. Audit `eventKey` uniqueness prevents repeated committed evidence on replay. Both journal and audit reject supported application mutation paths; raw database access remains privileged. Historical transactions predating this audit feature are not backfilled.

```mermaid
sequenceDiagram
  participant C as Authenticated caller
  participant S as Financial service
  participant M as MongoDB session
  C->>S: validated payload + actor/operation/key
  S->>M: snapshot transaction
  S->>M: lookup existing scoped key/fingerprint
  alt already committed
    M-->>S: same identity or conflict
  else new command
    S->>M: claim + conditional debit + bounded credit
    S->>M: linked DEBIT/CREDIT + immutable audit
    S->>M: majority commit
  end
  S-->>C: new201 / replay200 / sanitized error
```

## Read decisions and trade-offs

1. **Keyset over offsets:** account-direction `(account, createdAt desc, _id desc)` indexes support deterministic seek order and avoid deep offset traversal. Cursors are purpose-HMAC signed, versioned and bound to the caller/account/filter. A cursor never grants permission; ownership is checked again. A fixed upper timestamp suppresses later rows but separate page requests are not one snapshot. Historical in-flight commits can appear later.
2. **Exact bounded statements:** snapshot reads include opening history and interval movements, validate associated transactions/pairs and sum each safe integer with BigInt before string serialization. A 10,000-entry cap applies to all relevant ledger history before the requested end. Fail explicitly rather than certify a partial report. Large datasets need a separately designed background/incremental export.
3. **Explicit safe projections:** customers see financial identity, direction, amount/time/status, journal references and later reversal links. Keys, fingerprints, credential documents and private administrative reasons stay out. Administrative routes require the persisted system role.
4. **Prospective append-only audit:** event insertion is in the business transaction, not an after-commit log call. Required audit write failure aborts money. No fabricated historical authorization is added to existing data.

Query-plan evidence is local fixed-fixture evidence, not a production throughput claim. A hinted sender-index query is tested for an index scan, no blocking sort and expected key/document counts; unhinted planner choices can vary with cardinality and versions.

## Failure and recovery boundaries

Invalid/unauthorized requests perform no financial writes. Insufficient funds and bounded-balance conflicts abort the whole transaction. Driver transient retries remain bounded and callbacks contain no external calls. Unknown commit acknowledgement is resolved by the same scoped key; callers must keep that key. Snapshot sessions always end on success/error. MongoDB remains authoritative; no speculative financial cache is introduced.

No migration, index dropping or legacy reinterpretation is authorized. Reconciliation and statements report incompatible evidence without repair. Deployment rollback must account for expanded financial formats, not blindly run an older binary against new operation types. Further lifecycle/reversal decisions and accepted limitations are documented as those milestones are verified.

## Verification and delivery architecture

Approved CI separates frontend static/unit gates from an actual container platform acceptance job. The same disposable Mongo/Redis helpers and guarded Compose runner preserve financial invariants; CI does not add an alternate transaction path. A manually triggered reusable verification produces exact backend/frontend image archives with checksums. Only a dependent publication job receives registry-write permission, verifies source labels and emits commit-SHA tags/digests. API/relay/worker continue to share one backend artifact. Release/rollback requires compatibility with current reversal/outbox data and preserves persistent volumes. [CI/CD](ci-cd.md) records workflow jobs, trust boundaries and actual hosted-versus-local evidence; no deployment controller or Kubernetes is introduced.
