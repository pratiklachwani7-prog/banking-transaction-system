# Implementation plan: history, lifecycle and compensating reversals

**Date:** 2026-12-05. **Status:** Explicitly approved by the user 2026-12-05 together with specification sections 1–5; implementation in progress. All design/plan gates for Features 4–6 are satisfied. **Design:** [existing specification, sections 1–5](../specs/2026-12-05-banking-milestones-4-11.md). **Active scope:** Features 4–6 only; no frontend/Redis/queue/Docker/CI/deployment or legacy migration.

The latest user request explicitly asks to prepare specifications and implementation plans for all three features together and consolidate required approval. This authorizes drafting this combined plan before joint review; execution still requires explicit approval. Foundation design/plan approvals remain satisfied. No feature implementation is counted by creating this document.

## A. Continuation and engineering boundaries

- Continue `feat/banking-milestones-4-11`, based on the actual published foundation; do not restart from outdated `main`. Starting revision for this narrowed request: `b2a6f01b746400c04012c06b37e29c88dcc024d7`, clean and synchronized with origin.
- Existing MongoDB conditional balances, scoped idempotency, paired immutable journal and reconciliation are preserved. No new dependency is needed for the initial backend implementation: Node crypto, Mongoose, Express, Supertest and the existing replica-set harness suffice.
- Use only owned temporary replica-set fixtures. Never read application `.env`, connect tests to `MONGODB_URI`, drop existing indexes/records or reinterpret legacy money. Raw corruption/deletion is allowed solely within disposable test fixtures.
- Each behavior follows observed red → implementation → green → refactor → affected regression. Tests define the contract first; assertions are not weakened to fit the code. Keep bounded test-only checkpoints constructor-injected, inaccessible from HTTP.
- Maintain exact acceptance evidence, source review, security/docs review and intended staging before each verified feature commit/push. Optional PR failure does not block authorized implementation. No merge or deployment.

## B. Feature 4: history and audit foundation

### B1. Define boundary and parsing tests

Create `Backend/test/history.test.js` with the existing isolated database helper. Build valid fictional users/accounts/funding/transfers through production paths, with controlled equal timestamps only in raw disposable fixtures where needed to test ordering. Test:

1. Anonymous 401, foreign account 404, malformed ID/filter 400; either participating owner can read safe transaction detail while outsiders cannot.
2. Incoming/outgoing histories, operation and immutable `COMPLETED` status filters, inclusive-start/exclusive-end dates, exact ID search, empty history and no-match result.
3. Unknown/query-object/oversized parameters rejected; invalid/inverted dates; invalid page limit/cursor; cursor tampering/account/filter reuse refused.
4. Stable `(createdAt desc, _id desc)` order, tied timestamps, first/next/final pages, inserted rows between pages and no duplicates on traversal.
5. Safe projections exclude fingerprint, idempotency key, role/password documents and private reason text; ledger references trace back to the visible transaction.
6. Summary/statement exact integer-string totals, historical opening balance, interval movements, closing balance, full-history entry cap and fail-closed incompatible records. CSV fields escaped and spreadsheet-formula safe.

Run focused tests and record intended red failures before adding routes/services. Existing foundation tests supply the prerequisite financial behavior; do not replace database calls with superficial mocks.

### B2. Implement immutable audit events

Add `src/models/audit.model.js` and a focused `src/services/audit.service.js`. Allowlist event types/subject fields/actor-role snapshot/reason/result metadata; reject supported Mongoose mutation paths, existing-document saves, replacements and bulk mutations just as the financial journal does. A unique deterministic `eventKey` identifies each logical event; add chronological subject/actor indexes for reads. No arbitrary JSON body is persisted as metadata.

Create financial events inside the same session transaction as funding/transfers after journal creation and before commit. Derive event identity from committed transaction identity; a replay returns the prior result without a new audit event. Resolve current persisted role where an administrative authorization snapshot is needed; never trust role values supplied in requests. Extend startup/model initialization and isolated fixtures so required audit indexes exist before audited writes.

Add `Backend/test/audit.test.js`: authenticated system-only read authorization; audit immutability; one event per successful/replayed transaction; no event or financial residue on failure; failure after audit insert rolls all writes back. Keep the existing five financial checkpoint tests and extend with an audit checkpoint. Do not backfill historical events or require pre-feature transfers to have invented events.

Account creation becomes a session transaction with its audit event when lifecycle work is introduced. Trusted bootstrap remains a separately controlled operation; do not fabricate an earlier account-created audit for its preexisting fixture.

### B3. Implement read services and routes

Add `src/services/history.service.js`, `src/controllers/history.controller.js`, `src/routes/admin.routes.js` and, if needed, a small shared pagination/validation helper. Extend account/transaction routers while placing explicit subresource paths before broad `:id` matches. Expected endpoints:

| Endpoint | Boundary/result |
| --- | --- |
| GET `/api/accounts/:accountId/transactions` | Owned, bounded history plus next cursor |
| GET `/api/transactions/:transactionId` | Either participating owner, safe detail/journal references |
| GET `/api/accounts/:accountId/transactions/summary` | Owned exact aggregate totals |
| GET `/api/accounts/:accountId/transactions/statement` | Owned bounded snapshot JSON or CSV |
| GET `/api/admin/transactions` | System-only bounded monitoring using explicit safe projection |
| GET `/api/admin/audit-events` | System-only bounded chronological audit; private reasons never enter customer views |

Sign/version/filter-bind cursors with purpose-separated HMAC derived from server secret; use constant-time signature comparison and strict decoding/size limits. Recheck ownership every request. Define document projections explicitly and send `Cache-Control: no-store` for protected financial responses. No cross-request snapshot promise; statement operations use a real snapshot transaction and always end the session.

Add direction-specific compound indexes to `transaction.model.js` and ledger history indexes where justified by actual query shape. Capture isolated `explain('executionStats')` for representative history queries; document index scans/sorts and workload constraints without claiming a benchmark improvement. Additive indexes only; never `syncIndexes` or silently drop the obsolete global key index.

### B4. Feature 4 acceptance and publication

Run history/audit tests, all existing tests, syntax and full/production audits. Inspect actual indexes/query plans, sanitized errors, key binding and journal linkage. Update API/database/security/README/HLD/LLD/learning records with actual behavior. Review diffs/secrets, commit `feat(transactions): add owned history and immutable audit timeline` or an accurate equivalent, push to origin and verify the branch ref. Then proceed immediately to Feature 5; do not stop at this intermediate milestone.

## C. Feature 5: lifecycle and supported settings

### C1. State-machine contract and red tests

Create `Backend/test/accounts.lifecycle.test.js`. Retain ACTIVE/FROZEN/CLOSED; SUSPENDED remains omitted because no distinct rule is justified. Test the full owner/outsider/system matrix:

- New ordinary account is owned, INR, zero balance; creation and audit commit together.
- Owned details return a safe view; ordinary callers cannot read/manage others. System management uses separate explicit endpoints.
- System ACTIVE→FROZEN and FROZEN→ACTIVE require bounded reason; ordinary owners cannot bypass an administrative freeze.
- Owner/system ACTIVE→CLOSED requires exactly zero balance. CLOSED is terminal; FROZEN cannot close without explicit unfreeze. History stays readable.
- System issuance account rejects all ordinary lifecycle/settings commands.
- Only a bounded nickname is editable, never owner/kind/currency/status/balance through settings. Closed-account settings reject changes.
- Expected revision and action key are required; stale revision conflicts; same key/payload replays one action; changed payload conflicts.
- Truly absent lifecycle revision on old version-2 data is zero; null/negative/noninteger revisions are incompatible. Two competing revision-zero transitions have one winning state change.

Record red results before adding behavior. Do not auto-populate revisions on document reads or run a migration.

### C2. Models, service and API

Add optional lifecycle revision/nickname fields to `account.model.js` without financial defaults or read-time compatibility rewriting. Add `src/services/account-lifecycle.service.js` and thin controller methods. Model action claims as unique audit command identities or a focused command collection if implementation evidence requires it; pick one approach, not redundant claim stores. Recommended audit-only claim: deterministic unique eventKey derived **only** from unambiguously encoded `[actorId, commandOperation, idempotencyKey]`. Store the canonical payload fingerprint separately and compare it on replay; it includes account, action/status, expected revision, nickname/reason as applicable. Do not put payload or account into the unique key identity, which would allow conflicting reuse to create another effect. Save a small immutable action-result snapshot in the same transaction as the account update. Test changed payload and changed account under the same scoped key; both conflict. An identical replay returns the original command identity/result rather than reapplying it.

Conditional writes match account kind/version/status, expected revision and, for closure, balance zero. Revision zero matches only truly absent or numeric zero; update revision and state/nickname atomically. Revalidate actor ownership or persisted system role and protect the configured system account. After authorization, resolve a prior scoped key/fingerprint **before** current revision/state checks so an identical committed retry remains a replay after later state changes. Session transactions include command claim, state update and audit; failures abort all effects. Add checkpoints for claim/state/audit failure testing and bounded key-safe retry/cleanup. Test a lost acknowledgement after an actual lifecycle commit: one command/event, stable replay identity and ended session, including replay after a subsequent authorized state change.

| Endpoint | Input |
| --- | --- |
| GET `/api/accounts/:accountId` | Owned safe detail and lifecycle revision |
| PATCH `/api/accounts/:accountId/settings` | nickname, expectedRevision, idempotencyKey |
| POST `/api/accounts/:accountId/close` | expectedRevision, idempotencyKey |
| GET `/api/admin/accounts/:accountId` | System-only detail necessary for management |
| POST `/api/admin/accounts/:accountId/state` | target status, bounded reason, expectedRevision, idempotencyKey |

Validate exact allowlisted fields. Use non-disclosing 404 for inaccessible ordinary resources; distinguish invalid input, stale state/revision, nonzero balance and protected system account in sanitized responses. No generic account-update endpoint.

### C3. Concurrency and financial acceptance

Use real parallel sessions with controlled service checkpoints to race freeze/unfreeze/closure against transfers touching source and recipient. Assert an allowed serial outcome: a transfer either precedes the state change or retries/rejects against the changed state; no commit bypasses a committed inactive state. Race zero-balance closure against incoming funding/transfer and prove a closed account never receives a later financial credit through this service.

Compare before/after financial history and reconcile balances after state changes. Inject audit/command failures and prove state/revision/event rollback. Rerun the exact 100-debit regression after any account predicate/service change; count infrastructure failures separately. Resolve failures by root cause rather than allowing overdrafts or weakening tests.

### C4. Feature 5 acceptance and publication

Run lifecycle, history, audit and full regression plus syntax/audits. Update API/database/security and learning state-machine/concurrency sections, include the transition diagram and sequence showing shared-account write conflicts. Review and commit an accurate lifecycle milestone, push and verify the ref. Continue directly to Feature 6.

## D. Feature 6: compensating transfer reversals

### D1. Red acceptance matrix

Create `Backend/test/reversals.test.js` using actual fictional transfers. Test success; ordinary owner/outsider/anonymous denial; unknown/malformed original ID; funding, reversal-of-reversal and noneligible original rejection; same-key replay/conflict; different-key duplicate original; concurrent distinct/same-key attempts; recipient insufficient funds; frozen/closed/system accounts; overflow; every financial/audit failure checkpoint; unchanged original documents/journal; derived history linkage; healthy reconciliation and deliberately corrupted lineage detection.

Use immutable raw snapshots of original transaction and ledger before reversal and compare afterward. Failure creates no successful claim, balance mutation, audit or compensating journal residue. Corrected funds/status can allow retry of an aborted key because it never committed.

### D2. Extend financial command architecture narrowly

Extend `transaction.model.js` with immutable operation `reversal`, required-for-reversal `reversalOf` and authorizing audit linkage. Create unique `{reversalOf:1}` with partial filter `{formatVersion:2, operation:'reversal'}` so ordinary documents missing that field are excluded. Keep existing actor/operation/key uniqueness and add its existence to readiness. Preserve existing immutable transaction/journal hooks and original status COMPLETED.

Add `POST /api/transactions/:transactionId/reversals` behind the persisted system-role middleware. Request accepts only a key and bounded private reason. Derive amount/currency/inverted accounts from the eligible original; never accept arbitrary debit/amount/account overrides. Canonical fingerprint includes operation, original ID, inverted financial fields and normalized reason so changed requests cannot hide behind a reused key.

Refactor the existing financial service to share one explicit atomic write path for claim/debit/credit/pair/audit, retaining checkpoints and finally cleanup. Keep ordinary transfer/funding ownership logic untouched. The reversal branch is a separate persisted-system-authorized policy and requires active ordinary accounts, sufficient original-recipient funds and bounded original-sender credit. No distributed saga or system-issuance reversal.

Inside the session: load eligible immutable original, check prior reversal, claim scoped request, conditionally debit original recipient, credit original sender, insert two compensating journal entries, write authorization audit and commit. Generate stable transaction/audit IDs per logical attempt as needed to link them without a post-commit mutation. Driver retries must not duplicate claims/audit. No external calls in callbacks.

Resolve scoped-key uniqueness races through key/fingerprint replay. After authentication/authorization, inspect a prior scoped key/fingerprint before already-reversed/current-account-state checks. Resolve unique-original races separately: same committed key replays, a different committed reversal key returns ALREADY_REVERSED. An uncertain outcome resolves only through the same key/original; never apply another unkeyed financial effect. Test a lost acknowledgement after an actual reversal commit, stable identity/one effect/session cleanup and same-key replay after a later state change. Always end sessions on every branch.

### D3. Reconciliation/history semantics

Extend reconciliation tests first. Ordinary transfers retain actor/source-owner validation. Reversals require an existing completed ordinary original, exact inverted accounts/equal INR amount, one compensating record and matching immutable system-authorization audit evidence at commit time. Read the required audit evidence inside the **same snapshot session** as accounts/transactions/ledger; use bounded/indexed lookups and explicit incomplete-report errors on cap overflow. Extend interleaved-writer and cleanup tests to cover audit evidence too. Do not base historical authorization on whether that operator still exists/has the role today. Missing/multiple/mismatched lineage or audit produces structured issues. Statements naturally include compensating journal movements; originals stay unchanged.

Extend owned and system history projections with `reversalOf`, linked reversal identity and derived `reversalStatus`; filter derived status explicitly without pretending the immutable original became REVERSED. Do not expose private reasons/keys/fingerprints to customers. Test both sides' history and exact statement totals after compensation.

### D4. Feature 6 acceptance and publication

Run targeted reversal/history/reconciliation/immutability tests, then the complete expanded suite, syntax and audits. Repeat the 100 distinct debit scenario after financial changes; add concurrent reversal races with exact one-commit assertions. Review all original/compensation/account/ledger/audit invariants and documented limitations.

Update README, API/database/security, HLD/LLD/sequence diagrams, HANDOVER/ROADMAP and learning material. Commit the verified reversal capability with an accurate Conventional Commit, push and verify the remote hash. All three features must be implemented, tested, reviewed, documented and published before reporting 3/3.

## E. Documentation, review and final evidence

Maintain existing documents rather than duplicating them. Add one architecture document if needed to hold HLD/LLD/ER/sequence/state/decision records; link the API/database sources. Record actual commands/results at `docs/verification/2026-12-05-milestones-4-11.md`, amending active scope to 4–6 and preserving earlier checkpoints as historical. No invented performance numbers; query-plan observations are not capacity claims.

Extend `toLearn.md` without deleting foundation topics. Cover indexing/query plans/keyset versus offset complexity; signed cursor authorization; exact statement arithmetic; append-only audits; state machines/revisions/write conflicts; compensating reversal versus rollback/refund; uniqueness/idempotency; reconciliation lineage; and sagas/eventual consistency only as deferred alternatives. Each topic includes prerequisite, plain explanation, internal mechanism, actual source/function, example, trade-offs, mistakes, relevant commands/tests, official resource and interview Q&A. Personal mastery remains unverified.

Source review must specifically check role boundaries, customer projections, reason privacy, cursor filter binding, money bounds, legacy/index rejection, revision-zero compatibility, duplicate-original handling, same-key uncertain commits, no mutation of originals and transaction/session cleanup. Fix findings and rerun affected tests before staging.

Before each commit: inspect status/branch/remote/sync, review actual diff/tests/docs, scan intended files for secrets, stage only related project files, use Conventional Commits and verify push with `git ls-remote`. Preserve all unrelated changes. Attempt optional PR only after useful reviewable work exists; report token failure without blocking independent implementation. Never merge, deploy, force-push or expand credentials.

Final report must list per-feature capability/acceptance/limitations, actual test counts and financial demonstrations, source/docs inventory, learning topics, commit messages/full hashes/branch/ref evidence and PR/merge/deployment status. Recommend next three features based on actual outcome. Any genuine blocker leaves exact remaining task and truthful 0/3–3/3 status in HANDOVER.
