# Core Transfer Integrity Design

**Status:** Approved 2026-12-05; implemented and verified 2026-12-05. **Date:** 2026-12-04. See `docs/verification/2026-12-05-integrity-foundation.md` for acceptance evidence and limitations; proposal sections below preserve the approved decision record.

## Objective and scope

Make fictional account transfers authorized, atomic, concurrency-safe, traceable and safe to retry. Establish integration testing against an isolated transaction-capable MongoDB deployment. Include authentication boundary fixes needed to exercise transfers, transfer validation, ledger linkage, and controlled initial funding. Defer frontend, distributed infrastructure, fraud models and deployment.

## Current behavior and problem

The existing controller derives balances from ledger entries before opening its transaction. Concurrent requests can observe the same funds. It does not check sender ownership, and its insufficient-funds response does not stop execution. Existing idempotency keys are globally unique but payload mismatches and concurrent duplicate responses are not handled. See the audit for evidence.

## Alternatives

1. **Ledger-derived balance plus account version guard:** Keep ledger as balance source; update a version on the sender within the same transaction to force competing writes to conflict. Fewer stored balances, but aggregation and conflict/retry behavior require careful validation.
2. **Conditional account balance plus ledger (recommended):** Store an integer minor-unit balance on each account. Atomically decrement only when the account is active, owned by the caller and has sufficient balance; update the recipient and insert paired ledger records in the same transaction. Fast, explicit invariant and testable concurrency; requires reconciliation and a careful migration because balance is duplicated.
3. **Relational database migration:** Strong relational transaction tools, but a database migration adds operational and learning scope before the current system is understood. Defer until evidence justifies it.

MongoDB documents single-document conditional updates as atomic and supports multi-document transactions on replica sets and sharded clusters: [atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/) and [transactions](https://www.mongodb.com/docs/manual/core/transactions/). A standalone MongoDB deployment cannot run these transactions.

## Proposed invariants and data flow

- Amount is a positive safe integer in paise, with a documented upper bound; INR only for this milestone. API compatibility and conversion require explicit migration planning.
- Authenticate the caller; validate identifiers, distinct accounts, amount and bounded idempotency key. The sender must belong to the caller and both accounts must be active and currency-compatible.
- Scope idempotency keys to the authenticated actor and operation; store a canonical payload fingerprint and resulting transaction identifier. Same key and same payload returns the committed result; different payload returns a conflict. A unique database index resolves concurrent claims. Do not expose another user's result.
- Within one session transaction, claim the key, conditionally debit the sender, credit the recipient, insert one linked immutable debit and credit of equal amount, and record the completed transfer. Commit all or none. Retry only documented transient database errors with bounded attempts; unknown commit outcomes must be resolved via the idempotency record, not an unkeyed repeat. Always end sessions.
- Account balances and ledger totals must reconcile. No direct balance changes outside the transaction service. Initial funding uses a separately authorized system operation and the same paired-entry guarantees; define the system account's permitted negative balance explicitly before implementation.
- No external email calls inside the transaction or its retry callback. Notification failures cannot reverse or misreport a committed transfer; durable notification delivery is deferred.

## API and failure behavior

Proposed transfer request: `fromAccount`, `toAccount`, `amountPaise`, `idempotencyKey`. A newly committed transfer returns 201; a completed identical retry returns 200 with the same transaction identity. Invalid input returns 400; unauthenticated 401; unauthorized sender 403 or a consistently chosen non-disclosing 404; insufficient funds and mismatched key return distinct 409 responses. Unexpected failures return a sanitized 500 or retryable 503; internal errors and secrets are not returned. Final API contract and backwards compatibility require review in the implementation plan.

## Migration and rollback

Existing data and its units are unverified. Do not reinterpret or modify it automatically. Inventory accounts, ledger values and existing transaction records; back up and test restoration before any migration. Define a deterministic conversion and reconciliation procedure, fail on ambiguous or fractional values, and rehearse on a disposable copy. A rollback requires restoring a consistent pre-migration backup or a separately designed reversible migration; deploying old code against migrated data is unsafe. No destructive migration is authorized by this specification.

## Acceptance and verification

- Unauthorized or invalid requests produce no financial writes; zero, negative, fractional and unsafe amounts are rejected.
- A successful transfer creates exactly one transaction and two equal linked ledger entries; account balances reconcile with ledger totals.
- Injected failures at each write boundary leave no partial effects.
- With ₹1,000 and 100 distinct concurrent ₹100 requests under controlled conditions, exactly 10 succeed, 90 report insufficient funds, balance is zero and ledger entries reconcile. Control retry limits and unrelated throttling; classify infrastructure failures separately.
- Repeated and concurrent identical keys produce one financial effect and a consistent result; a changed payload conflicts.
- Tests cover auth, account status, self-transfer, invalid IDs, session cleanup, transient conflicts, unknown commit outcomes and system funding authorization.
- Integration tests run against an isolated replica set, never an existing user database. Record actual commands, versions and results.

## Risks and unresolved decisions

Existing data volume, currency units, test deployment availability, system funding policy and client compatibility are unknown. Stored balances introduce reconciliation risk; test and document recovery procedures. A single-node local replica set supports functional tests but does not demonstrate high availability. Review the proposed API breaking change and funding policy before implementation planning.

## Review proposal — 2026-12-05

Select two dependent functional features: (1) secure authentication and account authorization, including owned-account access and safe session handling; (2) atomic, idempotent transfers with paired ledger entries and reconciliation. Feature 2 depends on Feature 1, a transaction-capable isolated test database, and a reliable funding mechanism. Both require unit and integration tests; the transfer feature additionally requires concurrency and failure-injection tests described above.

Recommended decisions for approval:

1. Introduce `amountPaise` as a positive integer API field, with no silent interpretation of the existing `amount` field. This is a breaking contract change; document it and reject old requests clearly.
2. Use stored integer account balances and paired ledger entries for new-format data. Fail closed when legacy data is detected; do not migrate or delete any existing data. Design migration separately after inventory, backup and explicit authorization.
3. Use a system-only initial funding operation with an explicitly identified system account allowed to go negative solely for simulated issuance, subject to paired ledger entries, validation and idempotency. Ordinary accounts cannot go negative.
4. Return a non-disclosing 404 for an inaccessible sender account. Use separate request and response examples in the eventual API contract.

The user approved these decisions on 2026-12-05. Before execution, confirm how to identify an isolated test database safely and establish a transaction-capable local deployment. Existing database contents and client dependencies remain unverified. No legacy migration or deletion is authorized.
