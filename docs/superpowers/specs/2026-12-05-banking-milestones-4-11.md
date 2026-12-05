# Banking evolution: Milestones 4–11

**Date:** 2026-12-05 (Asia/Kolkata). **Status:** Sections 1–5 and the combined implementation plan explicitly approved by the user 2026-12-05; implementation in progress. All design/plan gates for Features 4–6 are satisfied. Sections 6–10 remain future proposals outside current implementation scope.

**Latest continuation scope:** finish all outstanding work through Milestone10. Features4–6 approvals remain satisfied. Existing sections6–9 (Milestones7–10) and [one combined plan](../plans/2026-12-05-frontend-performance-workers-containers.md) are ready for consolidated approval, still proposed until that approval arrives. Milestone11/CI and later phases are explicitly excluded. Earlier narrower scope notes below are historical; no completed approval is repeated and backend implementation continues independently while the new review is pending.

**Approval received:** user selected “Approve Milestones7–10 design +plan” on2026-12-05. All design/plan gates for4–10 are satisfied; earlier pending-scope paragraphs are historical. Continue to10 without requesting these approvals again. Actual Docker execution still needs a functioning runtime; OS-administrator/restart/paid changes and11/CI remain excluded.

**Current-session scope amendment:** The latest request narrows active implementation to Features 4, 5 and 6 only. Sections 1–5 and the shared financial/verification safeguards are the design submitted for current approval. Sections 6–10 (frontend, performance, Redis, containers and CI) remain future proposals and must not be implemented in this session. Initial administrative scope includes audit/history reads and account-by-ID management; broad customer-directory interfaces are deferred. Reuse this specification rather than creating a duplicate three-feature design. The latest request explicitly asks for specifications and plans for all three features together, so [the combined implementation plan](../plans/2026-12-05-history-lifecycle-reversals.md) is drafted for one joint approval before any production change.

This consolidates the eight requested milestone specifications for one review. The user's extended-development request authorizes their scope and routine decisions, but explicitly preserves mandatory completed-specification/plan approval gates. `AGENTS.md` working agreement 3 requires approval before planning or implementation; agreement 4 requires an approved implementation plan before substantial implementation. Approval here must be recorded explicitly. Existing foundation approvals remain satisfied and are not being repeated.

## 1. Verified starting point and objectives

The existing branch `feat/integrity-foundation` is clean and synchronized with origin at `7beadb40dd3d42be1e9e5b50e45f3d008fc4ef84`. This work uses a new branch derived from that revision: `feat/banking-milestones-4-11`, preserving `main` and the published foundation branch.

Fresh baseline on 2026-12-05: `rtk npm test` passed **43/43**, no failures/skips, **66,742.8681 ms**. The required concurrent debit test again produced 10 committed/90 insufficient-funds outcomes, final zero source balance and reconciled ledger. `rtk npm run check` parsed **31 JavaScript files**; `rtk npm audit --json` reported **zero vulnerabilities**. These are the existing baseline, not eight new milestones.

The repository contains a CommonJS Express/Mongoose API, immutable version-2 transactions/journal, protected owned accounts, a trusted fictional issuer bootstrap and snapshot reconciliation. It has no frontend, performance harness, Redis, worker, Docker or GitHub Actions workflow. Existing documentation and tests are retained. All examples, fixtures and loads use fictional data.

Goals: independently demonstrable history, lifecycle and reversal capabilities; a usable integrated frontend; measured performance; justified background infrastructure; reproducible containers; and evidence-based CI/continuous delivery. No existing database, credential, deployment or protected branch may be changed as a shortcut.

## 2. Shared invariants and architecture

MongoDB remains the authoritative source of accounts, committed financial state, ledger, audit and durable event intent. Every financial effect includes conditional balances, one committed transaction and exactly two linked opposite journal entries in one session transaction. Ordinary balances stay nonnegative and all individual values remain safe integer paise. Existing `amountPaise` bounds and actor/operation-scoped idempotency remain in force.

No automatic legacy conversion, backfill, journal deletion, historical status rewrite, index dropping or `syncIndexes` is introduced. New indexes are additive and version-scoped where necessary. New optional fields cannot disguise old missing financial format markers. Compatibility and schema-expansion tests must precede changes. Required indexes must exist before financial paths are admitted.

Customers operate on owned resources. Persisted `systemUser` supplies existing administrative authority; public registration, settings and frontend configuration cannot grant it. Administrative exceptions use separate explicit endpoints/services, never a relaxed ordinary-transfer ownership predicate. No database URI, JWT secret, issuer password or OAuth credential is included in the browser, logs, job payloads or Git.

```mermaid
flowchart LR
  Browser[React + TypeScript] -->|same-origin cookie| API[Express API + owner/role checks]
  API --> Domain[History / lifecycle / financial services]
  Domain --> Mongo[(MongoDB replica set)]
  Mongo --> Ledger[Paired immutable journal + audit]
  Mongo --> Outbox[Durable event intent]
  Outbox --> Relay[Outbox relay]
  Relay --> Queue[One BullMQ queue on Redis]
  Queue --> Worker[Notification worker]
  Worker --> Inbox[Durable fictional in-app notification]
  API --> Limits[Redis-backed abuse limits when enabled]
  Admin[Authenticated system operator] --> API
```

Redis/worker components belong to Milestone 9 and are absent until that milestone is implemented and verified. Financial transaction success must remain independent of Redis or notification availability; undelivered outbox work remains durable. Authentication throttling, when configured, fails safely on store failure rather than silently claiming enforcement.

## 3. Milestone 4: owned history, statements and audit timeline

### Functional contract

- `GET /api/accounts/:accountId/transactions`: owned-account history, default 25/max 100 per page. Filters are allowlisted direction (`incoming`/`outgoing`), operation, exact transaction ID, supported financial status, ISO date start (inclusive) and end (exclusive). Arbitrary regex searches and query objects are rejected.
- `GET /api/transactions/:transactionId`: customer-safe detail if the caller owns either participating account; otherwise non-disclosing 404. Include their journal references, amount, currency, timestamp, direction and later reversal linkage. Exclude fingerprints, keys, password/user documents and private administrative reasons.
- `GET /api/accounts/:accountId/transactions/summary` and `/statement`: authorized totals and bounded JSON/CSV statements. Dates are explicit; opening balance is the signed ledger before the start, movements are inside the interval, closing balance is opening plus movements. Totals use BigInt internally and decimal integer strings on the wire when aggregate values may exceed safe integers. Neither uses today's balance as a historical opening balance.
- System-only `/api/admin/transactions`, `/api/admin/customers`, `/api/admin/accounts` and `/api/admin/audit-events` provide bounded monitoring needed by Milestone 7. Customer overview exposes only necessary fictional name/email/ID metadata; no credential or role-changing operation.

Stored `status` is currently only `COMPLETED`; reject unsupported status values rather than inventing pending/failed persisted payments. After Milestone 6, a separate derived `reversalStatus` filter distinguishes reversed/not-reversed originals. A completed compensating transaction does not rewrite the original status.

### Pagination and indexing decision

Choose descending keyset pagination by `(createdAt, _id)` over offset pagination. Tied timestamps have a unique tie-breaker; deep pages avoid scanning an ever-larger offset. Add account-direction compound indexes `(fromAccount, createdAt desc, _id desc)` and `(toAccount, createdAt desc, _id desc)`, plus bounded admin/audit read indexes. Validate plans with representative data in Milestone 8 rather than promising index efficiency without evidence.

Cursors contain version, last tuple, upper watermark and a normalized account/filter binding, authenticated with a purpose-separated HMAC key derived from server configuration. Enforce size/type limits and reject tampering, a different account/filter and unsupported cursor versions with 400. Authorization is checked again on every page; a cursor never grants access. Newer rows are excluded by the watermark, but separate page requests are not a persistent database snapshot; an earlier in-flight commit can become visible later. Statements use one database snapshot for consistency.

Statements have an explicit initial 10,000 relevant-ledger-entry cap and time limit covering **all entries needed for historical opening balance plus interval movements**, not only the visible date window. Exceeding it returns a clear incomplete-report error, never a partial certified statement. Add safe integer values directly into BigInt (or use an exact server numeric representation); never convert an already rounded floating-point aggregate to BigInt. Reject incompatible financial rows. CSV contains controlled fields/escaped text and defends spreadsheet formula interpretation. Date range and identifier validation occur before queries.

### Audit design

Add an append-only audit collection with allowlisted event type, subject ID/type, actor ID, persisted role snapshot, timestamp, correlation/transaction identity, minimal before/after state and a bounded private reason when necessary. Financial audit events join the same financial transaction. Lifecycle/settings events join the same lifecycle transaction. Use unique event identity to prevent duplicate audit effects on retries. Reads are system-only; customer financial metadata is projected separately.

Audit begins prospectively; existing immutable financial records remain historical evidence. Do not invent or backfill administrative events for past activity. Application immutability hooks do not replace database least-privilege roles or independent backups.

### Acceptance

Ownership across list/detail/summary/statement; no information leakage; malformed dates/IDs/filters/cursors; incoming/outgoing and exact-ID filters; tied timestamps; stable page boundaries; inserts between pages; empty/final pages; exact statement arithmetic; CSV safety/cap; transactional audit rollback and no duplicate retry events. Existing 43 regression tests remain valid.

## 4. Milestone 5: secure account lifecycle

Retain `ACTIVE`, `FROZEN`, `CLOSED`; do not add `SUSPENDED` without a distinct business rule. Only ordinary accounts use this lifecycle. The designated system issuance account has no public lifecycle/settings mutation.

| Transition or action | Authorized actor | Preconditions |
| --- | --- | --- |
| Create → ACTIVE | Authenticated customer | Ordinary INR, balance zero, owner fixed by server |
| ACTIVE → FROZEN | System operator | Bounded reason, expected state/version |
| FROZEN → ACTIVE | System operator | Bounded reason, expected state/version |
| ACTIVE → CLOSED | Owner or system operator | Exactly zero balance, expected state/version |
| CLOSED → any other state | Nobody in this scope | Terminal state; history remains readable |
| Change display nickname | Owner | Bounded plain text, expected version; active/frozen only |

```mermaid
stateDiagram-v2
  [*] --> ACTIVE: create ordinary account
  ACTIVE --> FROZEN: system freeze
  FROZEN --> ACTIVE: system unfreeze
  ACTIVE --> CLOSED: owner/system + zero balance
  CLOSED --> [*]
```

Add owned detail/settings endpoints and separate administrative state-transition endpoints. Financial fields, owner, kind, currency and role cannot be edited through settings. Use conditional state/version writes in a MongoDB transaction with the audit event. Stale versions return 409; idempotent replay uses a bounded action key/fingerprint where actions are retryable. A truly absent lifecycle revision on existing version-2 accounts is treated as initial revision 0 explicitly, without rewriting records on read; null/malformed/negative revisions fail closed. A zero-revision conditional matches only absent or numeric zero and increments the revision atomically in that write. Test competing transitions on an existing version-2 account without a revision field.

Freeze/closure and financial writes touch the same account documents inside transactions. Existing source/recipient `ACTIVE` predicates plus write conflicts force a serial outcome and retry; a transfer cannot commit using a state invalidated by a concurrent committed transition. There is no persisted PENDING financial status today: in-flight constraints are represented by these conflicts, not an invented pending-payment table. A frozen account must be explicitly unfrozen before closure.

Acceptance: owner/admin permission matrix; invalid/terminal transitions; nonzero closure; settings injection; protected system account; frozen/closed transfers rejected; transfer-versus-freeze/closure races; audit failures roll back state; stale versions; key replay/conflict; preserved history and healthy ledger reconciliation.

## 5. Milestone 6: immutable compensating reversals

Scope: system-authorized **full reversal of a completed ordinary transfer**. Exclude funding reversal, partial refunds, reversal-of-reversal, pending-payment cancellation, chargebacks and closed-account recovery. A refund would be a distinct business payment and is not implied by this reversal API.

`POST /api/transactions/:originalId/reversals` accepts only `idempotencyKey` and bounded private `reason`. Amount, currency and inverted accounts come entirely from the original. Recheck the operator's persisted role. The new source is the original recipient; the new recipient is the original sender. Both must be active ordinary INR accounts; the new source must still have enough funds. Insufficient funds returns 409 without a financial effect or negative balance; an operator can investigate/unfreeze through the separate lifecycle, never bypass its rules.

Add immutable `operation: reversal`, `reversalOf`, and the required authorizing audit linkage to a new transaction. Original status remains `COMPLETED` and original transaction/journal documents remain byte-for-byte unchanged. History derives `reversalStatus` and reversal identity from the compensating record instead of mutating history. Require `reversalOf` for reversals and add unique `{ reversalOf: 1 }` with partial filter `{ formatVersion: 2, operation: 'reversal' }`, alongside existing scoped key uniqueness. Ordinary transfers/funding with no reversal reference must be excluded from that partial index.

The existing transaction architecture creates the claim, conditional debit, bounded credit, two opposite journal entries and authorized audit atomically. Same key and identical request replay the same reversal; changed reason/original under a reused scoped key conflicts. Different keys for an already reversed original return `ALREADY_REVERSED`; concurrent keys allow exactly one compensation. Duplicate-original uniqueness and duplicate-key outcomes are distinguished. Unknown commit results are resolved by the same scoped key and original lineage, never a fresh unkeyed debit.

Reconciliation must explicitly recognize this narrow exception to sender ownership: an ordinary transfer still requires actor == source owner; a reversal instead requires the exact completed original, inverted accounts/equal amount/INR, one unique reversal and immutable system-authorization audit evidence at commit time. Read this evidence inside the same bounded snapshot session as financial records; exceed a documented audit-evidence cap explicitly rather than returning a partially healthy report. Do not require the operator still to hold a role years later to reconcile historical authorization. Detect missing originals, wrong lineage, reversal-of-reversal, multiple compensation and missing/mismatched authorizing audit.

Failure before commit has no payment; database rollback undoes uncommitted writes; reversal is a new business transaction after an earlier successful commit. No distributed saga is needed for these one-database guarantees.

Acceptance: success; owner/outsider denial; replay/conflict; duplicate/different/concurrent keys; recipient insufficient funds; frozen/closed accounts; credit bounds; failures at every write boundary; unchanged original records; history linkage; healthy post-reversal reconciliation and deliberately corrupt lineage detection.

## 6. Milestone 7: React/TypeScript banking frontend

Create `Frontend/` inside this repository, reusing the existing backend. Use React + TypeScript with Vite, a modest router and an API client; avoid an unnecessary server-rendering framework or state platform. Keep dependency versions locked, reviewed for runtime compatibility and audited at implementation time. Use semantic HTML and responsive CSS tokens/components; the interface must be a coherent banking simulation, not placeholder cards or hardcoded balances.

Customer routes: registration/login/logout; dashboard and owned account list/detail; balance and status; create account; nickname settings/eligible closure; transfer entry → explicit review → commit/retry → confirmation; account-scoped history/search/filter/detail; summaries and statement download. Beneficiaries and physical cash deposit/withdrawal are absent in the backend and therefore omitted rather than faked. Fictional initial issuance is clearly an administrative action; ordinary withdrawals are ordinary transfers to another fictional account.

Admin routes: customer/account overview, state transitions with reason and confirmation, transaction monitoring/details, reversal review/submit/results, reconciliation findings and administrative audit timeline. The existing system identity logs in through the normal authentication mechanism; there are no embedded admin credentials or frontend role grants.

Browser authentication uses the existing HttpOnly cookie and a new sanitized `/api/auth/me` endpoint for current identity/role. Do not persist bearer tokens in localStorage. Development uses a same-origin API proxy; production-oriented static serving/proxying keeps UI and API under one origin. Return 401 to a login state and 403 to a permission state; UI route guards improve navigation while the backend remains authoritative. Clear client state on logout. No broad credentialed wildcard CORS policy is introduced.

Use integer money throughout: parse rupee text lexically into integer paise (at most two decimal places), reject exponential/grouping ambiguity, and format exact INR values without float round-trip errors. Keep large aggregate integer strings exact. Each submitted transfer/reversal retains one generated key through network errors and retryable responses; double-click protection is UX, not the correctness boundary. A changed confirmed payload generates a new key only as a new intentional operation.

Provide accessible labels/errors/focus, keyboard navigation, visible status, loading/empty/failure states, narrow/mobile layouts and explicit fictional-data labeling. No secrets in Vite variables or generated bundles. Do not treat CSS hiding as role enforcement.

Acceptance: TypeScript/build/lint; money-parser/API-client/component tests; browser end-to-end registration/login/logout, owned accounts, issuance/transfer/history, lifecycle and reversal admin workflows; unauthorized route/API checks; insufficient funds, invalid forms and safe retry; responsive/keyboard checks. E2E boots its own app and disposable replica set; it never reuses a running development database. Browser screenshots and actual workflow assertions support the UI completion claim.

## 7. Milestone 8: performance measurement before optimization

Establish a reproducible bounded local benchmark after functional acceptance. k6 is preferred if safely available; otherwise a dependency-light Node HTTP harness is justified for this machine. It must use a separate application process, owned ephemeral loopback endpoint and synthetic isolated database. Reject arbitrary external target URLs. Document closed-loop load limitations and load-generator saturation; no public-service load is authorized.

Record CPU model/logical CPUs/RAM, OS/runtime/package versions, Mongo replica-set configuration, dataset counts, workload distribution, warm-up, concurrency, measurement duration and connection-pool settings. Workloads cover authenticated owned history/account reads and uniquely keyed transfers; expected business conflicts are separate from transport/5xx failures. Capture attempted/committed throughput, mean/p50/p95/p99 latency, error classes, backend CPU-time delta/RSS and supported Mongo execution statistics.

Begin with a bounded representative dataset (e.g. 1,000 synthetic transfers) and fixed 1/10/25-client runs, repeating comparable scenarios. Confirm all financial state reconciles after each run. Larger stress runs require explicit documented bounds. No numerical improvement or throughput target is asserted in advance.

Choose an optimization only from evidence: query shape/indexes, redundant reads, payload projection, connection-pool configuration or proven blocking work. Do not cache balances, remove legacy/index safety, weaken audit writes or drop old indexes to improve a graph. Capture the same benchmark before/after with the same seed, workload and environment; report regressions/no improvement honestly. Preserve raw result artifacts and distinguish functional load evidence from production capacity.

Acceptance: runnable guarded harness; actual baseline/after measurements; percentiles and error accounting; query-plan evidence; an evidenced optimization or an explicit finding that a proposed optimization was not justified; unchanged security/concurrency/reconciliation regression. Frontend bundle/build measurements and browser behavior are included without inventing network-user metrics.

## 8. Milestone 9: Redis and reliable asynchronous work

Justification: authentication abuse throttling and durable transaction notifications are named unresolved requirements. Redis is not a balance cache, payment lock or financial system of record. Use it for configured shared login/registration rate limits and one BullMQ queue. Do not add a second message platform or cache account/ledger/history data before consistency and measured benefit justify it. Evaluate cache-aside and invalidation in the decision record; intentionally omit a speculative cache.

Rate-limit keys must avoid plaintext email/token disclosure. Use atomic bounded-window Redis operations with expiry, clear 429/Retry-After responses, and a documented fail-safe unavailable-store policy. Test limits with real Redis; do not substitute a mock for atomic/store correctness. Do not apply unrelated throttling to the controlled 100-debit acceptance scenario.

Financial transactions write an outbox event in the same MongoDB session as money/journal/audit. A relay leases pending events, publishes stable-ID queue jobs and records delivery progress with recovery-safe leases. Queue duplication is expected after a crash between publication and marking dispatched; stale leases are recoverable. Only minimal internal identifiers belong in jobs.

The worker creates a durable fictional in-app notification with a unique event/recipient identity, independent of an external mail provider. Expose owned notification list/read state and bounded system job-status/failed-job inspection. This makes the asynchronous capability demonstrable without real SMTP or credentials. The same queue can later support statement work; do not claim that unimplemented workload complete.

Configure bounded attempts, exponential backoff/jitter, stalled-job handling and retained terminal failure status. Record structured sanitized errors and attempts; no token/email-content dumps. Graceful shutdown stops new claims and closes workers/Redis/database resources with a deadline. Restart tests prove redelivery/recovery and idempotent Mongo notification effects. Redis loss cannot roll back an already committed transfer; undispatched Mongo outbox intent can be republished after recovery. Delivery is at least once; arbitrary external email exactly-once delivery is not promised.

Acceptance: real isolated Redis integration; 429/expiry/store outage policy; rollback creates no outbox; committed event survives relay outage; duplicate jobs one notification effect; retry exhaustion/failed status; crashed/stalled worker recovery; relay lease recovery; owned/admin status authorization; graceful shutdown; healthy financial reconciliation while Redis is down. Completion requires real store/worker evidence, not just API mocks.

## 9. Milestone 10: Docker and Compose

Containerize frontend/proxy, backend, MongoDB replica set, Redis, relay and worker as justified by implemented services. Use locked dependency installs, minimal pinned/versioned bases, multi-stage frontend builds, non-root application execution where practical and explicit graceful signal handling. `.dockerignore` excludes Git, node_modules, local data, test artifacts and every real `.env`/credential file. Runtime secrets are not build arguments or baked layers.

Compose uses named persistent data volumes, a new isolated project namespace, a one-member local MongoDB replica set, idempotent empty-volume replica-set initialization, health/readiness checks and dependency health ordering. Initialization may configure the newly owned replica set; it must not seed users, issue funds, migrate data or delete existing volumes. Issuer bootstrap remains a separate explicit operator command. Resource limits, internal service networking and loopback-only development ports are documented. Redis persistence is configured for the queue; Mongo outbox remains recoverable durable intent.

An isolated test profile uses distinct volumes/project/credentials and verifies financial transactions against the containerized replica set. Never target the developer's existing data service. No `down -v`, prune or volume deletion is part of ordinary scripts. Document development versus production-oriented settings; local Compose is not a production availability design.

Acceptance where Docker is available: actual image builds, non-root/process/health checks, service communication through UI/API, queue delivery, a containerized integrity test run, restart persistence without destructive cleanup and graceful shutdown. If Docker cannot run locally, preserve explicitly unverified configuration and obtain real runner evidence when possible; do not claim this milestone fully verified from YAML inspection.

## 10. Milestone 11: GitHub Actions CI and continuous delivery

CI on pushes/PRs provides least-privilege read-only jobs for deterministic installs, backend lint/syntax/tests, frontend lint/format/type/component/build, actual transaction-capable Mongo integration, browser E2E, dependency audits and Docker builds/container scanning. Use a Linux runner with disposable test services; remove the test helper's hardcoded-Windows assumption via an explicit portable test-only binary selection without permitting arbitrary application database URIs.

Pin external actions to reviewed full commit SHAs and document update policy; lock runtime/base versions at implementation and verify security advisories. Never use `pull_request_target` to execute untrusted checked-out code with secrets. PR/fork jobs have no registry/deployment permissions. Avoid storing real financial or personal data in artifacts. Bound job timeouts/concurrency and retain test/benchmark/build diagnostics without credentials.

Continuous delivery publishes versioned backend/frontend/worker images to GHCR only on controlled trusted release/manual triggers with narrowly scoped `packages: write`. Produce immutable SHA tags, digest/version metadata and test/build artifacts; do not claim publication if permissions prevent it. Reference digests in release readiness instructions and define reviewed application rollback, preserving expanded financial schema compatibility. Existing APIs with new reversal/outbox records must not be rolled back by blindly running an old incompatible binary.

No deployment environment is configured or approved. This scope supplies CI and gated delivery/readiness documentation; actual deployment, paid hosting, repository policy changes, secret/credential changes and merges require separate explicit authorization. Any future environment must supply TLS, protected secrets, replica-set/database roles/backups, Redis controls, health/observability and approval rules.

Acceptance: workflow/actionlint or equivalent validation; local-equivalent checks; ordinary push with no permission bypass; actual Actions run IDs/status where readable; actual image publication/digests where permitted; fork permission isolation; no secrets in artifacts; precise delivery-versus-deployment distinction. A workflow file alone is not a successful run or deployed application.

## 11. Current environment evidence and external gates

Read-only checks on this machine found Node 26.13.0 and GitHub CLI 2.103.3. Docker, redis-server, redis-cli and k6 are not on PATH; expected Docker Desktop installation paths are absent. WSL reports default version 2 but no installed distribution. These facts limit local container/Redis verification; they do not block designs or independent backend/frontend implementation after approval. Do not change OS virtualization, install a WSL distribution, alter credentials or accept paid licenses silently.

GitHub Actions run listing currently succeeds and reports zero runs. Actions policy/permissions endpoints return 403. The prior PR creation failure remains historical until a normal authorized attempt proves otherwise. Workflow push, run execution, registry publication and optional PR creation must be tested through ordinary permitted operations later, not presumed either available or blocked. Never modify credential scopes or repository policy as a workaround.

Docker/Redis verification can use an available trusted local runtime or permitted CI runner once implemented. The status report must label unavailable parts partial/unverified and continue independent work. No new dependency, container, worker, benchmark, workflow or public artifact was installed/started/published merely to prepare this specification.

## 12. Dependencies, completion and documentation obligations

Dependency order is history → lifecycle → reversals → integrated frontend → measured performance → justified Redis/outbox → containers → CI/delivery. Independent review, fixtures and documentation may be delegated, but shared financial changes must remain coordinated. Each milestone has its own acceptance gate and truthful Git milestone; an intermediate report never ends authorized implementation.

After specification approval, prepare milestone-specific implementation plans under `docs/superpowers/plans/`. Obtain plan approval where still required; the user may explicitly confirm that their advance authorization covers plans derived within this reviewed specification. Begin each applicable behavior with an observed failing test, then implement, refactor, run targeted plus affected regression checks, review diff/secrets/docs and commit/push verified work. Do not relax assertions to meet the eight-count target.

Maintain README, HANDOVER, ROADMAP, API/database/security docs, HLD/LLD diagrams, performance/results and infrastructure runbooks as they become true. `toLearn.md` gains beginner prerequisites, mechanism, project files/commands, examples, alternatives, pros/cons, mistakes, tests and official resources. Per concept, distinguish introduced/implemented/further-study/practical-revision; interview-ready status requires the student's personal verification, not AI implementation.

Current milestone status: **4–11 all proposed, none newly implemented or complete.** A mandatory unsatisfied gate, unavailable critical runtime or actual execution limit must be recorded precisely with remaining independent work and continuation. Do not count documents, mocks, configuration or partial workflows as completed functional/infrastructure milestones.

Kubernetes, multiple backend replicas/load balancing/HPA, Prometheus/Grafana/tracing, cloud/IaC and evaluated fraud models remain subsequent roadmap phases. They are not added simply to claim technologies.

## 13. Official technical references

- [MongoDB atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/) and [transactions](https://www.mongodb.com/docs/manual/core/transactions/): preserve conditional writes and replica-set transaction guarantees.
- [React: building from scratch](https://react.dev/learn/build-a-react-app-from-scratch): repository-local client build options; React/TypeScript are the user's preferred direction.
- [BullMQ retries](https://docs.bullmq.io/guide/retrying-failing-jobs), [idempotent jobs](https://docs.bullmq.io/patterns/idempotent-jobs) and [stalled jobs](https://docs.bullmq.io/guide/jobs/stalled): explicit retry/recovery/deduplication design.
- [Docker Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/): health-conditioned readiness, alongside application runtime error handling.
- [GitHub publishing Docker images](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images) and [secure use](https://docs.github.com/en/actions/reference/security/secure-use): controlled registry permission and action pinning. Exact release/action/runtime versions will be verified when planning/implementing rather than assumed from this design.
