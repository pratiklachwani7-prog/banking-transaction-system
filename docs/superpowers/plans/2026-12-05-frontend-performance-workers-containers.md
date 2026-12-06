# Implementation plan: frontend, measurements, workers and containers

**Date:** 2026-12-05. **Status:** Explicitly approved by the user via the consolidated approval prompt on2026-12-05, together with specification sections6–9; implementation in progress. No repeat design/plan gate remains for Milestones7–10. **Design:** reuse [existing specification, sections 6–9](../specs/2026-12-05-banking-milestones-4-11.md). No duplicate design is created. CI/deployment and administrator/restart host changes remain excluded.

The latest continuation request reaffirms Features 4–6 approval and extends the target through Milestone 10. It preserves mandatory completed-specification/plan review and asks to consolidate approvals. This document is the concrete plan for one review of Milestones 7–10; no implementation may begin merely because it exists. **Milestone 11, CI workflows, registry publication, cloud provisioning, deployment, paid infrastructure and OS-administrator changes are excluded.** Features 4–6 proceed independently under their existing approval.

## A. Entry conditions and shared safeguards

1. Inspect current Git status/staging/branches and preserve interrupted work. Do not reset, discard user edits or restart from outdated local `main`. Continue the feature branch containing verified foundation/history/lifecycle/reversal commits. Verify actual milestone evidence instead of assuming old counts remain current.
2. Finish acceptance, documentation and publication of Features 4–6 before depending on them. Reuse their actual API contracts, account state rules, irreversible historical journal records, scoped idempotency and reconciliation. Do not relax money or authorization predicates to support UI or faster benchmarks.
3. All automated tests and loads own their disposable MongoDB replica set and synthetic fictional data. Never load the developer's `.env`, connect destructive tests to `MONGODB_URI`, use an existing running bank database, drop existing indexes/data or expose service credentials. Test services bind loopback or a separately owned container network.
4. Keep application secrets server-side. No JWT/issuer/OAuth/database/Redis credential belongs in Vite variables, bundles, images, queue payloads or committed examples. Browser API identity uses HttpOnly cookies and explicit server authorization. No wildcard credentialed CORS.
5. Select exact dependency/base-image versions when implementing, inspect official compatibility/security information, lock reproducible versions, and audit. No speculative versions are claimed installed by this plan. Existing Node/Express/Mongoose architecture stays authoritative; no microservices or saga engine.
6. For applicable behavior, observe red → implement → green, then affected regression/source/security review. Component API mocks can test UI states but cannot replace full-stack or real Redis/database verification. Record actual commands, raw measurements and limitations; never mark configuration as executed infrastructure.

## B. Milestone 7: professional integrated banking frontend

### B1. Session/API foundations — tests first

Add backend tests for sanitized `GET /api/auth/me`: anonymous/expired/revoked/deleted-user 401, valid session returns only necessary current user and persisted role, never password/hash/token/secret. Add bounded system-only account-monitoring reads needed by the admin UI if the completed backend lacks them; owners cannot access these endpoints and filters/identifiers/page limits are validated. Reuse existing transaction monitoring and account-by-ID management. A broad customer directory is not needed merely to fill a dashboard.

Implement the smallest backend endpoint/controller/router additions after red evidence. Keep role enforcement at the server, not in a browser-configured flag. Add `Cache-Control: no-store` to protected identity/financial views. Startup/session defaults and cookie security remain intact.

Create `Frontend/` with React, TypeScript and Vite, locked dependencies, `tsconfig`, lint configuration, component test setup and scripts for dev/typecheck/test/build. Use a modest router and typed API module rather than an unnecessary server-rendering framework or global state platform. Development proxies relative `/api` to the local API under the same browser origin; configure the expected frontend origin exactly so cookie-write checks remain effective. No production credential is needed to build static assets.

### B2. Pure money/API state tests

Write failing tests for `src/lib/money.ts`: lexical positive rupee input to integer paise, one/two decimal digits, whitespace policy, limits, zero/negative/fractional-overprecision/exponent/grouping/string-invalid inputs, and exact formatting for safe balances and aggregate integer strings. Use integer/BigInt arithmetic and convert to Number only after proving safe bounds. Do not parse money through floating-point multiplication or format large aggregate values by a lossy Number conversion.

Write API/session/pending-operation tests before the client implementation: credentials included, response-code classification, 401 clears identity/protected state, 403 produces permission feedback, malformed bodies and network errors are handled, and logout clears customer/admin cached views. Do not persist bearer tokens in localStorage/sessionStorage. A pending request retains one normalized payload/key through retryable/uncertain responses; changed confirmed payload is a new deliberate operation. If pending non-secret metadata survives refresh, bind it to the current actor and clear it on logout/user change. Never log keys alongside credentials or private reason text.

### B3. Actual customer and admin pages

Implement a consistent application shell with semantic navigation, typography/spacing/color tokens, reusable form/status/empty/error/loading components and responsive desktop/mobile layout. Keep fictional-data labeling visible; avoid invented balances or decorative metrics. Reusable components should support keyboard focus, associated labels, accessible errors and disabled/pending feedback.

Customer routes/workflows:

- Register/login/logout and protected dashboard restored through `/auth/me`.
- Owned accounts, zero-balance ordinary account creation, account detail/balance/status, nickname settings and eligible zero-balance closure with expected revision.
- Transfer entry → explicit source/destination/amount review → confirmed keyed submission → success identity or same-key retry state. Double-click prevention supplements database idempotency.
- Incoming/outgoing history with server filters/search and cursor navigation; detail/journal references/reversal linkage; exact summaries and statement download.

Admin routes/workflows:

- Bounded account monitoring/detail; freeze/unfreeze/eligible closure with required reason/revision and explicit confirmation.
- Transaction monitoring/detail and supported full reversal review/submission, using the original transaction identity and same key on uncertain retries.
- Reconciliation health/findings and bounded administrative audit history. Private administrative metadata stays in authorized admin responses.
- Clearly labeled fictional issuance if an initial-funds UI is provided; only the existing system identity can call it. Never ship an issuer password/token or role-grant endpoint in the frontend.

Do not invent beneficiary, physical deposit/withdrawal, partial refund or unsupported special reversal APIs. Account management UI must reflect ACTIVE/FROZEN/CLOSED rules and cannot silently override backend restrictions.

### B4. Full-stack browser verification

Add Playwright (or a justified equivalent) E2E configuration, `Frontend/e2e/` specs and a guarded test launcher, e.g. `Backend/test/helpers/e2e-server.js`. The launcher creates its own temporary replica set, synthetic users/system account and random server secret, starts only owned loopback application/frontend processes and tears them down gracefully. It does not read `.env` or accept an arbitrary existing application URI. Same-origin proxy/origin values must match the real browser URL. Fixtures use trusted model/bootstrap functions; no browser-exposed test-only privilege route is added.

Browser acceptance covers real registration/login/logout and session restoration/expiry, owned versus foreign accounts, account creation/settings, fictional funding/admin permission, transfer confirmation and history/detail, insufficient funds and invalid input, freeze/unfreeze/closure, reversal and reconciliation. Assert actual backend/database identities and final financial state, not only a success toast. Component tests can inject a lost-response UI state; a full-stack retry must still prove one transaction effect. Check mobile layout, keyboard interaction, loading/empty/errors and capture real screenshots in a documented artifact location without credentials.

Run frontend lint/type/component/build, browser E2E and the complete backend regression suite; audit both dependency graphs. Review client storage/network handling, protected-route authorization, input conversion, bundle variables and actual screenshots. Update README/API/security/HLD/LLD/learning documentation with real setup and limitations. Commit and push the verified frontend milestone; immediately continue to measurement work.

## C. Milestone 8: controlled performance baseline and evidenced optimization

### C1. Guarded harness and measurement tests

Use k6 if safely available; otherwise choose a dependency-light Node HTTP/autocannon runner with an explicit justification. Add a reusable harness under `Backend/benchmark/` or `Backend/scripts/benchmark/`, with pure percentile/accounting tests and a guarded integration smoke test. The runner starts a separate application process, the owned disposable replica set and a fixed synthetic dataset; it refuses arbitrary external target URLs or the application database URI. Keep the load-generator process separate from the server whose CPU/memory is measured.

Define fixed seed/workload options, bounded warm-up/duration/client counts (initially 1/10/25), and a modest representative dataset (e.g. 1,000 synthetic transfers). Record process count, CPU/logical CPUs/RAM/OS/runtime/package versions, database configuration, connection-pool settings and dataset sizes. Preserve raw JSON results plus a concise dated performance report; generated large/noisy artifacts are not committed unnecessarily.

Measure authenticated history/account reads and uniquely keyed transfers. Account for attempted requests, successful HTTP responses, committed financial effects, expected business conflicts, transport/5xx errors, elapsed duration/RPS, mean/p50/p95/p99 latency, backend CPU-time delta and RSS. Percentiles use a documented calculation. Report closed-loop/load-generator saturation and single-machine/single-node limitations rather than extrapolating production capacity.

### C2. Baseline before changes, same workload after

Run baseline measurements before optimizing. Capture representative query execution statistics for history/admin paths and relevant payload sizes, frontend production bundle sizes and supported browser loading measurements. Do not call functional test durations an API benchmark.

Choose the next change from observed evidence: query shape/index use, redundant reads, payload projection, a demonstrable blocking operation or a justified connection-pool setting. Write a failing regression or measurable acceptance boundary where appropriate, implement the narrow change and rerun the same workload with comparable seed/environment/options. Keep unsuccessful/no-improvement results rather than fabricating an uplift. No optimization may remove legacy/index readiness, ownership/audit validation, atomic paired writes or accurate reconciliation.

After every load, reconcile financial state and verify no negative ordinary balances/duplicate effects. Rerun the exact 100 distinct concurrent debit scenario plus concurrent reversal/idempotency regressions after financial changes. Repeat enough comparable runs to expose variability; report ranges/sample counts, not an invented statistically conclusive claim.

Acceptance: real reproducible guarded baseline; raw latency/throughput/error/resource/query evidence; a justified optimization with comparable after measurements, or an explicitly supported finding that a proposed optimization was not warranted; full financial/security regression and honest remaining bottlenecks. Update performance architecture/learning documentation, review, commit/push and proceed.

## D. Milestone 9: Redis abuse controls and durable asynchronous notifications

### D1. Real runtime readiness and bounded scope

Redis is not presently installed on the host, and Docker/WSL-distribution availability was not verified as usable. Recheck actual tooling before claiming runtime access. Use only a trusted isolated local Redis instance or an explicitly permitted owned container runtime. Do not install a WSL distribution, enable virtualization, require administrator changes/restarts, expose ports publicly or accept a paid license silently. If real Redis cannot safely run, continue independent implementation/configuration and label Redis-dependent verification blocked/partial; mocks are not acceptance evidence.

Justified use cases are shared login/registration abuse limits and **one BullMQ notification queue**, not cached balances or speculative financial history caching. Record the cache-aside/expiry/invalidation evaluation and the decision not to add an unjustified cache. MongoDB remains financial/audit/outbox authority. Lock/audit Redis client/BullMQ versions at implementation; use one client/connection approach with explicit ownership/shutdown, not redundant queue technologies.

### D2. Rate-limit red tests and implementation

Add `Backend/test/rate-limit.test.js` plus a guarded real-Redis helper and startup/config validation tests. Write failures for atomic shared limits, expiry/reset, 429/Retry-After, malformed input, hashed identity keys, explicit disabled-local mode, configured-store failure and graceful connection cleanup. Use synthetic identities and a test key prefix; never flush an existing Redis database. Ensure configured abuse-control failure is explicit/fail-safe rather than silently claiming enforcement; do not place unrelated throttling on the 100-debit acceptance test.

Implement a focused Redis connection module and authentication rate-limit middleware with atomic bounded-window operations/TTL, sanitized logging, documented server-side configuration and health state. Redis credentials stay runtime-only. Test actual middleware/API behavior through isolated services, not just a stubbed counter.

### D3. Mongo outbox, one relay and one worker

Add constrained outbox and notification models, initialized indexes, a transactional event insertion helper, relay module and BullMQ worker entrypoint. Example source boundaries: `src/models/outbox.model.js`, `notification.model.js`, `src/services/outbox.service.js`, `src/workers/relay.js`, `notifications.js`, and owned/admin notification/job-status routes.

Write failing real-database tests first: transfer/funding/reversal commits one durable outbox event in the **same session** as balances/journal/audit; rollback creates none; same-key payment replay creates no new event. Preserve original financial checkpoint tests and add an outbox boundary. Event payload contains stable internal IDs/minimal event type, not passwords, tokens, private reason text or copied arbitrary request bodies.

The relay atomically leases due pending events and publishes a stable queue job identity, with recovery-safe lease expiry. Do not treat a crash after queue publication but before marking dispatched as impossible. The worker inserts a durable in-app notification with unique `(eventId, recipientId)` identity; retrying a delivered job cannot create another effect. Mongo receipts/outbox status distinguish pending/dispatched/completed/terminal failure sufficiently for recovery and system inspection. Queue state is not the only evidence that a notification still needs processing; recover work after Redis loss without losing durable intent.

Use bounded attempts, exponential backoff/jitter, stalled-job recovery, sanitized structured error/attempt records and retained failed-job inspection. Provide owned notification list/read operations with proper authorization and bounded administrative job/failure status. Financial writes remain possible when Redis is down because they commit durable Mongo intent; configured authentication throttling has its separately documented unavailable-store policy. No external SMTP message is sent by default, and no exactly-once external delivery is claimed.

### D4. Failure/restart acceptance

Run real Redis + Mongo tests for duplicate publication/processing, relay lease expiry, worker crash/stall/restart, failure after durable notification insert but before acknowledgement, retry exhaustion/terminal inspection, owned/admin access, Redis outage/recovery, publication gap recovery and graceful process shutdown. Require one notification effect per event/recipient and stable financial reconciliation throughout. A successful retry or stalled recovery is not another payment.

Add explicit signal/deadline handling: stop new leases/jobs, allow bounded in-flight work, close queue/Redis/database resources and expose structured readiness. Run backend/frontend regressions, audits and controlled load comparison where middleware/outbox changes affect measured behavior. Record at-least-once guarantees, deduplication limits, runtime prerequisites and evidence. Commit/push verified work; clearly separate any genuinely blocked real-runtime checks.

## E. Milestone 10: Docker and Compose, verified only by execution

### E1. Readiness and reproducible configuration

Recheck `docker version`, `docker compose version` and daemon reachability. Current evidence is that Docker CLI/Desktop is absent and WSL has no distribution; the plan does not authorize OS-administrator installation, restart, virtualization changes or paid infrastructure. If a normal user-space/trusted runtime is unavailable, implement independently reviewable configuration after approval but mark actual builds/startup unverified and explain the exact blocker. **Milestone 11 CI is excluded; do not introduce an Actions workflow merely to evade the missing runtime.**

Create frontend/backend Dockerfiles and `.dockerignore`, a static/proxy configuration as needed, `compose.yaml`, a clearly separate test override/profile and a minimal idempotent replica-set init script. Reuse the backend image for relay/worker entrypoints when appropriate. Verify exact supported Node/Mongo/Redis/base image releases/digests when implementing, use lockfiles/`npm ci`, multi-stage frontend build and non-root application execution where practical. No secrets/data/Git/node_modules/test screenshots enter build contexts or layers.

Compose contains frontend/proxy, API, one-node **MongoDB replica set**, Redis and the implemented relay/worker. Use internal service discovery, separate named Mongo/Redis volumes, health-conditioned startup, restart/graceful-stop/resource settings and loopback-only public frontend/API ports as needed. Database and Redis ports stay private unless a specific loopback debugging workflow requires them. Redis persistence supports queue recovery; Mongo outbox retains durable event intent independently.

Replica-set initialization applies only to the newly owned isolated container database/volume, handles already initialized state safely and waits for writable-primary readiness. It does not seed users, issue money, migrate existing records or drop data. Trusted issuer setup stays an explicit operator command with dedicated empty-database safeguards. Environment examples have placeholders; mounted/runtime secrets are never committed. Distinguish a local developer topology from a production-ready high-availability deployment.

### E2. Portable isolated container tests

Adapt test binary selection to discover/provide a Linux `mongod` without hardcoding Windows paths while retaining the owned-server URI guard. A container test profile uses its own project/volumes/test identities and cannot silently reuse the persistent developer database. Prefer running the existing owned replica-set harness inside a suitable test image; if a service-based integration helper is necessary, it must create and positively verify its own isolated database/server, never accept arbitrary `MONGODB_URI` as a shortcut.

Add configuration validation tests/check scripts for required replica-set, networks, no embedded secrets, health dependencies and source paths. These checks can run without a daemon where tooling allows, but they are **not** substitutes for `docker compose config`, image builds or running containers. Document exactly which validation actually executed.

### E3. Actual container acceptance when available

Run a distinct synthetic verification project and retain actual command/status evidence for:

1. Configuration validation and reproducible frontend/API/worker image builds.
2. Multi-service startup, health status and writable-primary replica-set readiness.
3. Browser frontend availability and API/database/Redis/relay/worker network communication.
4. Registration/login/logout, account creation, fictional issuance, transfer/idempotent retry, owned history, lifecycle, reversal and healthy reconciliation through real container services.
5. Durable notification delivery/failure inspection and graceful shutdown.
6. Restart persistence using sentinel synthetic records across appropriate service restarts, without deleting volumes.
7. Applicable isolated financial/concurrency/reversal tests inside the container test environment and no negative ordinary balances.

Do not automate `down -v`, volume removal or prune in routine scripts. Document non-destructive stop/restart/status/log/exec/test commands and clearly warn that manual volume removal destroys data and is not authorized merely by normal setup instructions. No existing host database is contacted. An inability to execute Docker leaves this milestone **implemented but unverified/partial**, never fully complete.

Update README, architecture/network/volume diagrams, Docker runbook, security/learning guide and dated verification results. Review dependency/image/context/secret boundaries, commit and push coherent configuration or verified container work with truthful status. Do not claim image publication, deployment or CI exists.

## F. Publication, review and stopping evidence

Each completed milestone needs actual functional acceptance, relevant unit/integration/browser/regression checks, security audits, financial reconciliation, source review, accurate documentation and verified Conventional Commit/push. Preserve interrupted work and stage only intended files. Check actual remote/default branch/previous merge state before PR decisions; no force-push/history/timestamp changes or unreviewed merge.

Root maintains HANDOVER/ROADMAP/API/database/security/HLD/LLD/learning documents throughout; reuse existing reports and add bounded performance/container runbooks only where they serve new evidence. Learning covers frontend architecture/accessibility/session state, latency/throughput/query plans/pooling/scaling, Redis/cache invalidation/queues/outbox/at-least-once consumers and Docker images/layers/network/volumes/health/isolation. Personal mastery is never inferred from AI implementation.

Final report distinguishes implemented/tested/verified/published/merged/deployed for every milestone through 10; includes test counts, real financial/concurrency/reversal results, measured before/after performance, Redis recovery evidence, actual Docker command results or precise absence, commit hashes/remote refs/PR status, remaining limitations and exact continuation. An optional PR issue does not stop independent work; a missing mandatory runtime is reported honestly after safe alternatives and independent tasks are exhausted. No fabricated runtime, metrics, delivery guarantee or milestone completion.
