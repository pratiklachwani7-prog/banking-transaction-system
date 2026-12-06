# Financial data model and integrity rules

All monetary examples are fictional INR values. New financial records use `formatVersion: 2`. No legacy conversion, automatic migration or destructive maintenance is authorized by this milestone.

## Collections

| Model | Important fields | Responsibility |
| --- | --- | --- |
| User | email, name, password hash, systemUser | Current identity and privileged issuance/diagnostic role. Password and role are excluded from ordinary selections. |
| Account | user, status, currency, formatVersion, kind, balancePaise | Owned account with an explicit stored minor-unit balance. |
| Transaction | actor, operation, fromAccount, toAccount, amountPaise, currency, status, idempotencyKey, fingerprint, formatVersion | Immutable identity and canonical request record for one committed effect. |
| Ledger | transaction, account, type, amountPaise, currency, formatVersion | Immutable debit or credit linked to its transaction and account. |
| Token blacklist | token, createdAt | Logout revocation with TTL housekeeping. |
| Audit | eventKey, eventType, actor, actorRole, subjectType/subjectId, optional transaction/reason/result | Unique append-only prospective financial and administrative evidence; private reasons are never customer financial metadata. |
| Outbox | eventId, transaction, operation, recipients, status, availableAt, leaseOwner/leaseUntil, dispatchAttempts/processingAttempts, lastErrorCode | Durable prospective notification intent and bounded delivery/recovery state; not financial authority. |
| Notification | eventId, recipient, transaction, operation, readAt, createdAt | Recipient-owned in-app receipt, unique per event/recipient; no copied secret or private reason. |

Account status is `ACTIVE`, `FROZEN` or `CLOSED`; the present API creates active ordinary accounts and does not expose arbitrary status mutation. Account kind is `ordinary` or `system`. Ordinary creation ignores caller-supplied balance, owner, kind and version values and starts at zero.

Lifecycle now exposes only [allowlisted audited transitions](lifecycle.md), not arbitrary status updates. Optional nickname and nonnegative integer revision support settings/stale-write protection. Missing revision on existing version-2 data means initial0 without read-time rewriting; null/malformed values are rejected. Account creation/audit and lifecycle command/audit each use atomic sessions. Command eventKey identifies only actor/operation/key; fingerprint separately covers account/action/revision/reason/settings, preventing conflicting key reuse. Audit result snapshots preserve sanitized before/after command state for system review.

Amounts are positive integer paise, at most 1,000,000,000,000 per operation. Balances are safe integers. Ordinary balances must be nonnegative. The configured system issuance account may be negative within safe integer bounds solely through controlled fictional funding.

## Invariants and write boundary

For each new committed transaction:

1. One immutable transaction record identifies the authenticated actor and operation.
2. The source belongs to that actor; source and recipient are distinct and active.
3. Both accounts use version 2 and INR. Transfers use ordinary accounts; funding uses the configured system source and an ordinary recipient.
4. A conditional source decrement and bounded recipient increment succeed together.
5. Exactly one source debit and one recipient credit match the amount and transaction identity.
6. All writes use one MongoDB session transaction; failure aborts every financial effect.
7. An ordinary balance equals credits minus debits and remains nonnegative through the service path.

The service uses snapshot reads, majority write concern, bounded retry options and explicit session cleanup. No external email calls occur inside the retryable callback. Completion status is written inside the transaction; uncommitted documents do not serve as externally visible payments.

Sources: [service](../Backend/src/services/transaction.service.js), [account schema](../Backend/src/models/account.model.js), [transaction schema](../Backend/src/models/transaction.model.js), [ledger schema](../Backend/src/models/ledger.model.js).

## Indexes and idempotency

- User email and revoked token values are unique.
- Accounts index owner and owner/status for protected lookups.
- Version-2 transactions have a partial unique `(actor, operation, idempotencyKey)` index.
- Version-2 journal entries have a partial unique `(transaction, type)` index.
- Source/recipient and journal account indexes support lookups.
- Blacklist TTL housekeeping removes expired revocation data; expiry enforcement never depends on immediate deletion.
- Transaction history indexes `(fromAccount, createdAt desc, _id desc)`, `(toAccount, createdAt desc, _id desc)` and chronological admin reads; ledger account/time/ID and audit subject/time/ID indexes support bounded protected reads. Audit eventKey is unique.

The fingerprint covers canonical operation, normalized source/recipient IDs, amount and INR. Repeating an actor/operation/key with the same fingerprint returns the committed identity; changed financial payload conflicts. Keys belonging to another actor do not reveal that actor's result.

Indexes are correctness dependencies. A legacy global `idempotencyKey` index conflicts with scoped-key guarantees even if legacy documents are absent. Readiness must detect incompatible indexes without automatically dropping them. Follow the implemented readiness checks; never run `syncIndexes` as implicit migration.

## Immutability and trust boundaries

Ledger and transaction models reject supported query updates/deletes, replacements, bulk mutations and saves of existing records. Raw collection access and database administrators can bypass Mongoose middleware. Restrict credentials and preserve independent backups; do not expose generic mutation endpoints.

The service validates references; MongoDB ObjectId fields do not establish relational foreign keys. [Reconciliation](reconciliation.md) checks orphans, exact pairs, actor ownership, currency, amount limits, format and stored balances. It detects discrepancies without deciding how to repair them.

New funding/transfers add `TRANSACTION_COMMITTED` evidence inside the same session. A retry does not append another event; a failure after event insertion rolls back all effects. Events are prospective, not backfilled. Snapshot transaction detail/statements validate matching journal pairs and use exact integer aggregation. See [architecture decisions](architecture.md) and [history](history.md).

Reversals add immutable operation/lineage/authorizationAudit fields. Reversal-only partial unique original-reference index prevents duplicate compensation while excluding ordinary records without reversalOf. Original transaction/journal are unchanged. Matching TRANSACTION_REVERSED system evidence commits with the inverse pair. Reconciliation reads required audit references in the same bounded snapshot and verifies lineage rather than applying ordinary source-owner authorization to this administrative exception. Missing current operator records do not rewrite history.

## Durable receipt intent and delivery state

`outbox.model.js` gives each new financial event a unique `financial-<transactionId>` event ID and unique transaction reference. `appendFinancialOutbox` requires an active caller session; eligible ordinary-account owners are captured/deduplicated from the participating accounts. The financial service initializes outbox/notification collections and indexes before entering its transaction callback, then appends the outbox after audit and before commit in that same session. An outbox write failure therefore aborts the new financial effect. Historical payments are not automatically backfilled. Host integration acceptance passed; six real Redis tests additionally exercise duplicate delivery, queue-loss recovery, retries and crash boundaries. See [workers](workers.md) for the exact evidence and remaining review limits.

Outbox identity/transaction/operation/recipients are immutable schema fields; delivery state is intentionally mutable. States are `pending`, `dispatched`, `completed` and `failed`. Conditional lease-owner writes, lease expiration, available time and bounded dispatch attempts coordinate competing relays. The dispatch index is `(status, availableAt, leaseUntil, _id)`; chronological administrative reads also have a time/ID index. Queue publication can be repeated after a crash or delayed receipt, so Redis is not the durable uniqueness authority.

`notification.model.js` has unique `(eventId, recipient)` and recipient/descending-ID read indexes. Worker delivery upserts notifications and completes the outbox event inside one snapshot/majority Mongo transaction; repeated completion is safe. `readAt` is the only exposed recipient mutation, scoped to that recipient. No debit, credit or reversal occurs in the worker. Queue jobs contain only the event ID; notification rows reference the financial identity instead of copying money, credentials or private reasons. Recipient notification and system job-monitor routes are mounted in the application and passed both actual-app route tests. See [workers](workers.md) for runtime acceptance.

Redis authentication counters and BullMQ structures are nonfinancial operational state. Redis AOF plus `noeviction` supports queue retention, while Mongo outbox intent survives independently. Neither Redis restoration nor a notification receipt certifies ledger reconciliation. Compose named volumes retain Mongo data/config and Redis state across appropriate container restarts; retention is not backup/restore verification. See [Docker](docker.md).

## Legacy data and migration

Financial fields lack defaults that could disguise legacy documents on read. Financial operations reject incompatible format markers instead of interpreting old `amount` values as paise. Account reads reject incompatible records; reconciliation reports them explicitly.

A future migration requires unit/index inventory, verified backup and restore, deterministic conversion rules, rehearsal and reconciliation on a disposable copy, explicit approval and a rollback strategy. Deploying new code must not convert existing records or drop indexes automatically.

## Isolated verification and limits

[The test helper](../Backend/test/helpers/database.js) starts its own loopback replica set and guarded test database without loading the application URI. Raw writes in integration tests deliberately corrupt or reset disposable fixtures; they are not production maintenance commands.

One-member functional tests verify the exercised transaction and snapshot behavior, not production availability, backup quality, multi-node failover or capacity. Reconciliation's 10,000-record-per-collection cap is an explicit educational workload limit. See [learning guide](../toLearn.md) for mechanisms, alternatives and interview questions.
