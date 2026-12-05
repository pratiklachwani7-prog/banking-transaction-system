# Implementation plan: integrity foundation

**Status:** Approved 2026-12-05; implementation and acceptance verification complete 2026-12-05. Git publication evidence is recorded in `HANDOVER.md` after actual push. **Design:** `docs/superpowers/specs/2026-12-04-core-transfer-integrity-design.md`. No legacy migration is authorized.

## Objective and scope

Deliver (1) secure authentication and account authorization and (2) atomic, idempotent transfers and paired ledger entries. Preserve existing data; reject legacy financial records rather than silently converting them. Exclude frontend, deployment, distributed infrastructure and fraud models.

## Readiness and baseline

1. Inspect Git status, branch, remote, history, tracking state and worktrees; protect user changes. Prepare an isolated workspace if feasible. Record baseline syntax and existing test results.
2. Inspect local Node and MongoDB tooling without reading credentials. Choose a disposable replica-set test database with an explicit test-only URI and guard against non-test targets. Never drop or modify existing databases. Document setup and cleanup before use.
3. Introduce the smallest justified test harness and API test dependencies. Add unit and integration commands. Verify the harness detects a deliberately failing test before proceeding.

## Feature 1: authentication and account authorization

**Files:** auth controller, middleware, user model, account controller/routes, app, tests and security/API documentation.

1. Write and run failing tests for bearer and cookie authentication, invalid and revoked tokens, deleted users, logout without a token, cookie security configuration, unauthorized account access and system-user authorization.
2. Correct token parsing and logout flow, reject deleted users, configure cookies for the environment, and ensure backend account ownership checks. Avoid returning internal errors. Validate authentication input at boundaries.
3. Run unit and integration tests plus existing regression checks. Verify unauthorized requests cannot read or modify another user's accounts. Document token transport, security assumptions and limitations.

**Acceptance:** valid sessions work through supported transports; missing, invalid, revoked or deleted-user sessions fail safely; account ownership and system-only access are enforced; logout is safe and repeatable. Tests run against isolated fixtures.

## Feature 2: atomic and idempotent transfer ledger

**Files:** transaction and account models, ledger model, transaction controller/routes, a focused transaction service, tests and API/database/security documentation.

1. Write failing tests for positive integer `amountPaise`, account ownership and status, currency, distinct accounts, insufficient funds, correct paired ledger linkage and no partial writes under injected failures.
2. Add versioned financial data and fail closed on legacy records. Store bounded integer balances in paise. Implement conditional debit and recipient credit plus transaction and two linked entries inside one MongoDB session transaction. Always end sessions. No external calls inside retryable work.
3. Write failing tests for actor-and-operation scoped idempotency, concurrent identical requests, different payload reuse and unknown commit outcomes. Implement a unique claim, canonical fingerprint, consistent replay, bounded transient retries and sanitized failure responses.
4. Add system-only simulated funding with an explicitly identified system account allowed negative solely for issuance. Test authorization, validation, idempotency, balanced entries and failure atomicity.
5. Test reconciliation and the controlled 100 concurrent withdrawal scenario: ten successes, ninety insufficient-funds responses, final zero balance and matching ledger. Record infrastructure errors separately. Verify malformed, fractional, zero, negative and unsafe amounts produce no writes.

**Acceptance:** every committed transfer has one debit and one equal credit; ordinary balances never become negative; atomic failures leave no partial effects; duplicate requests create one financial effect and mismatched payloads conflict; stored balances reconcile to the ledger; test results support every claim.

## Tests, security and verification

Use red-green-refactor for each behavior. Run targeted tests after each change, then the complete unit and integration suite, syntax checks, applicable lint and acceptance checks. Record commands, versions, results and limitations. Review error disclosure, cookie configuration, secrets, privilege boundaries, money bounds, session cleanup and concurrency. Do not weaken assertions to make tests pass.

## Migration and rollback

Do not change existing data. New-format operations must reject ambiguous legacy records with a clear error. A future migration requires inventory, verified backup and restore, conversion and reconciliation on a disposable copy, and separate explicit approval. Roll back application changes via a reviewed revert; do not run old code against new-format data without a separately designed compatibility strategy.

## Documentation, review and milestones

Update README, API/database/security/testing documentation, roadmap, handover and learning backlog with actual behavior and evidence. Review diffs, test results and secret exposure. Commit and push each verified feature as a coherent Conventional Commit; report hashes and push status. Pause for unavailable dependencies, significant design changes or required authorization. Completion requires both feature acceptance suites, documentation and push verification.
