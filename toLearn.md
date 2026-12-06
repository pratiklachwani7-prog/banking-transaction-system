# Banking integrity learning guide

## Extended-session learning status — Milestones 4–13

**Latest scope:** Milestones1–10 are implemented/verified; Milestone11 CI/CD remains governed by its approved plan and actual hosted report. The user now explicitly approved the completed combined Milestone12 Kubernetes and Milestone13 observability design/plan. Kubernetes topics30–34 now have actual local runtime evidence; monitoring topics35–37 remain under implementation until their separate acceptance. Production/cloud deployment (Milestone14) and AI/ML fraud intelligence (Milestone15) are excluded. Frontend, performance, Redis, Docker, CI and subsequent cluster/monitoring results belong in their dated reports. Do not infer runtime verification or personal mastery from configuration or an implementation.

The [eight-milestone design](docs/superpowers/specs/2026-12-05-banking-milestones-4-11.md) introduces the topics below. Its sections 6–9 and the [Milestones 7–10 plan](docs/superpowers/plans/2026-12-05-frontend-performance-workers-containers.md) are approved. Reading or AI implementation never establishes personal mastery. Use these learning states independently: introduced; implemented in project; runtime verified (only with evidence); requires further study; requires practical revision; interview-ready only after personal verification.

| Topic group | Current project/learning status | Initial mechanism to study |
| --- | --- | --- |
| Keyset pagination, compound indexes, historical statements | Approved implementation underway; requires further study | Sort by timestamp + unique ID; bind cursor to filters; compute opening/movement/closing values exactly |
| Append-only administrative audit | Approved implementation underway; requires further study | Commit an immutable audit event in the same database transaction as the business change |
| State machines and optimistic versions | Approved implementation underway; requires further study | Allowlisted transitions + expected revision prevent stale state changes |
| Compensation versus database rollback/refund | Approved implementation underway; requires further study | A new inverse payment preserves the committed original; pre-commit rollback creates no payment |
| React/TypeScript, accessible forms, E2E | Implemented; 14 unit/component and 2 actual Edge tests passed; requires personal revision | A typed same-origin client consumes real APIs; backend permissions remain authoritative |
| Throughput, latency percentiles, profiling/query plans | Harness implemented; consult current performance report for full measurements | Measure the same isolated workload before/after an evidence-driven change |
| Redis, BullMQ, outbox, leases, idempotent consumers | Integrated; six real Redis tests passed; reconnect review/status tracked in workers report | Durable Mongo event intent bridges publication gaps; delivery can repeat, financial effects cannot |
| Images, containers, replica-set-aware Compose | Images actually built; complete Compose runtime/persistence acceptance in progress | Build/runtime separation, health, volumes and networking need actual container verification |
| CI, continuous delivery, controlled release permissions | Introduced in design; workflow unimplemented | Automated test/build gates differ from package publication and deployment |

Extension learning notes below explain the approved mechanisms; final implementation/test details must be checked against the actual source and dated verification report. Official starter resources are linked in the consolidated specification. The foundation topics below describe existing verified code and still require the student's own study/revision.

This guide explains concepts introduced in the backend integrity milestone. All examples use fictional INR accounts. Study both the mechanisms and their limits. Actual execution results belong in verification documentation; inclusion here does not claim personal mastery or production readiness.

## 1. ACID and financial transactions

**Meaning:** ACID names atomicity, consistency, isolation and durability. A database transaction groups several operations into one committed outcome.

**Why:** A transfer must not debit one account while failing to credit the recipient. Separate database calls cannot provide the required grouping on their own.

**Internals:** Atomicity makes grouped writes commit together or abort. Consistency combines application invariants with database constraints. Isolation governs concurrent observations. Durability concerns preservation of acknowledged commits. A transaction does not automatically invent correct business rules.

**Implementation:** [transaction.service.js](Backend/src/services/transaction.service.js) creates a transfer, conditionally changes both balances and writes both journal entries inside `session.withTransaction`, using snapshot reads and majority write concern. Session cleanup occurs in `finally`.

**Example:** A 10,000-paise transfer has a transfer identity, source decrement, recipient increment, debit and credit. An injected failure after either journal write must leave all financial state unchanged.

**Alternatives/trade-offs:** Independent writes with compensation expose partial effects until recovery. Relational transactions can provide similar grouping, but switching databases adds migration work. We retain the approved MongoDB architecture.

**Interview Q:** Does atomicity alone stop overspending? **A:** No. A transaction can atomically implement a wrong balance rule. Conditional debit predicates and correct conflict retries enforce nonnegative ordinary balances.

## 2. MongoDB replica sets

**Meaning:** A replica set is a MongoDB topology with a primary and potentially additional members maintaining replicated state. The financial operations require transaction-capable topology.

**Why:** A standalone server cannot exercise this project's multi-document transaction behavior. Mocked database methods cannot establish real rollback guarantees.

**Internals:** The primary accepts writes and members maintain replication history. A single-member replica set supplies transaction topology for local tests but has no additional member available for failover.

**Implementation:** [database.js](Backend/test/helpers/database.js) launches a disposable local replica-set process through `mongodb-memory-server` using the installed executable. It binds loopback, generates a guarded test URI and never loads the application `.env` or database URI.

**Example:** [database.test.js](Backend/test/database.test.js) changes records in a real session, deliberately throws and confirms the original collection survives unchanged.

**Alternatives/trade-offs:** A managed test cluster offers more realistic topology but requires stronger provisioning and isolation controls. Containers remain deferred; the local executable avoids that new operational dependency.

**Interview Q:** Does one-member test success prove high availability? **A:** No. It verifies the exercised transactional behavior, not elections, multi-node failover, disaster recovery or production latency.

## 3. Sessions, snapshots and cleanup

**Meaning:** A session carries transaction context. A snapshot provides a consistent database view rather than combining unrelated moments from different reads.

**Why:** Financial decisions must use coherent state. Reconciliation reading old balances and new journal entries could otherwise report corruption that never existed.

**Internals:** Every grouped operation receives the same `session`. Competing writes can produce transient conflicts; the transaction callback may execute again. Operations in a session transaction run sequentially, not in parallel promises on that session.

**Implementation:** [transaction.service.js](Backend/src/services/transaction.service.js) and [reconciliation.service.js](Backend/src/services/reconciliation.service.js) end sessions in `finally`, including failures. Financial retry callbacks contain no external provider calls. Diagnostic reads use raw collection data so defaults cannot conceal missing format markers.

**Example:** A reconciliation test commits a separate database transaction between collection reads. The current report still sees the earlier consistent state; the next report sees the newly committed state.

**Alternatives/trade-offs:** Uncoordinated reads are simpler but can create false alarms. Persisted snapshots introduce their own lifecycle work. Long transactions hold resources, so query and retry budgets matter.

**Interview Q:** Why keep email outside the callback? **A:** A retry can repeat it, and MongoDB cannot roll back external sends. Durable notifications need a separately designed outbox or equivalent workflow.

## 4. Atomic operations and race conditions

**Meaning:** A race occurs when correctness depends on concurrent execution order. A conditional single-document update evaluates its predicate and change atomically.

**Why:** Reading a balance, checking it in JavaScript and decrementing later lets several callers spend the same observed funds.

**Internals:** The debit includes `balancePaise >= amountPaise`; `$inc` decrements only if it matches. A competing account write inside another transaction causes conflict/retry rather than permission to reuse stale funds.

**Implementation:** [transaction.service.js](Backend/src/services/transaction.service.js) checks modified-record counts for conditional debit and credit updates. Ordinary debits require sufficient funds; credits guard the safe integer balance limit. Both occur inside the same financial transaction.

**Example:** An ordinary account with 100,000 paise can support ten 10,000-paise debits. One hundred concurrent requests must not all succeed because they began with the same balance.

**Alternatives/trade-offs:** In-process locks do not coordinate multiple servers. Distributed locks add infrastructure and failure modes. Version-guarded optimistic concurrency is possible; this milestone uses conditional balances plus database transactions.

**Interview Q:** Why a transaction if the debit is already atomic? **A:** One-document atomicity does not group the recipient balance, transfer record and journal pair with that debit.

## 5. Retryable conflicts and uncertain commits

**Meaning:** A transient conflict may succeed on retry. An unknown commit outcome means the client cannot confidently determine whether the database committed.

**Why:** Treating every timeout as a failed payment can duplicate a payment that actually committed. Unbounded retries can also exhaust resources.

**Internals:** Driver error labels separate eligible database retries from business rejections. Retrying a commit resolves the same transaction; starting an unrelated payment is a different operation.

**Implementation:** [transaction.service.js](Backend/src/services/transaction.service.js) uses the driver's bounded transaction options. Duplicate-key and uncertain-commit recovery look up the same actor/operation/key using primary majority reads. Unresolved outcomes ask the client to retry the same key.

**Example:** The database commits but the response connection fails. Repeating the original key returns the committed transaction identity instead of issuing a second debit.

**Alternatives/trade-offs:** A generic failure is easy but financially ambiguous. An asynchronous status workflow can support longer recovery, but needs explicit persistent states and client interaction.

**Interview Q:** Should insufficient funds be retried as a transient error? **A:** No. It is an evaluated business condition, not an infrastructure conflict to retry indefinitely.

## 6. Idempotency and unique indexes

**Meaning:** An idempotent payment API makes repeated equivalent requests produce one financial effect. A client key identifies one logical operation.

**Why:** Clients retry after timeouts and users submit twice. Read-before-create checks alone race when simultaneous requests both see no existing record.

**Internals:** A compound unique index claims `(actor, operation, idempotencyKey)`. A fingerprint of canonical financial fields distinguishes equivalent retries from inconsistent key reuse. Database uniqueness resolves simultaneous claims.

**Implementation:** [transaction.model.js](Backend/src/models/transaction.model.js) defines the version-2 partial unique index. [transaction.service.js](Backend/src/services/transaction.service.js) normalizes account identifiers and fingerprints operation/source/recipient/amount/currency. New commits return 201; equivalent replays return 200 with the same identity.

**Example:** Repeating `demo-payment-1` for the same 10,000-paise payment creates one transfer and two entries. Reusing it for 20,000 paise returns `IDEMPOTENCY_CONFLICT`.

**Alternatives/trade-offs:** Global key uniqueness unnecessarily couples users. A separate claim collection adds a record and retention policy. This design uses the committed transfer itself. Legacy global indexes require readiness review, never automatic dropping as a migration shortcut.

**Interview Q:** Is a payload hash sufficient? **A:** No. Two identical payments can be intentional. The key identifies intent; the fingerprint detects inconsistent reuse of that intent.

## 7. Integer money and bounded arithmetic

**Meaning:** `amountPaise` expresses whole minor units. One fictional rupee equals 100 paise; the API does not silently convert decimal rupees.

**Why:** Binary floating point cannot represent every decimal fraction exactly. Converting legacy `amount` values silently also risks interpreting unknown historical units incorrectly.

**Internals:** Amounts must be positive safe integers within the explicit transfer maximum, currently 1,000,000,000,000 paise. Stored balances remain safe integers. Conditional updates check limits before arithmetic.

**Implementation:** Validation and `MAX_AMOUNT_PAISE` live in [transaction.service.js](Backend/src/services/transaction.service.js). Schema validation supplements request checks. Fractional, zero, negative, unsafe and old-`amount` requests fail. Reconciliation uses BigInt sums and decimal-string totals.

**Example:** A fictional 100-rupee transfer sends `amountPaise: 10000`. `amountPaise: 100.5` fails instead of being rounded. `amount: 100` is rejected under the new contract.

**Alternatives/trade-offs:** Decimal database values support exact decimals but require disciplined driver/API conversion. Integer minor units are straightforward for INR; supporting other currency conventions requires an explicit contract extension.

**Interview Q:** Why BigInt if every payment is a safe integer? **A:** Aggregate journal totals can exceed that range even when each payment is bounded. Exact summation prevents rounding-driven discrepancies.

## 8. Paired ledgers and fictional issuance

**Meaning:** Each committed operation has one source debit and one equal recipient credit linked to an immutable transaction identity.

**Why:** A balance alone cannot explain its origin. Linked entries establish an audit trail and make missing or mismatched financial effects detectable.

**Internals:** Ordinary balances equal credits minus debits. Funding creates a paired debit on the designated issuance account rather than an unexplained credit. Only controlled issuance permits its system source to go negative, within safe bounds.

**Implementation:** [ledger.model.js](Backend/src/models/ledger.model.js) stores account/transaction links and a partial unique `(transaction, type)` index. Model mutation guards protect supported journal paths. [transaction.service.js](Backend/src/services/transaction.service.js) writes pairs atomically. Funding requires a current system user and configured `SYSTEM_ACCOUNT_ID` owned by the issuer.

**Example:** Issuing 100,000 paise puts the fictional system source at -100,000 and recipient at +100,000. A later ordinary transfer moves value without changing the combined account total.

**Alternatives/trade-offs:** Ledger-derived balances avoid duplicated state but need aggregation and concurrency protection. Stored balances accelerate conditional debits but require reconciliation. These invariants support the simulation, not a full real-bank chart of accounts.

**Interview Q:** Do model hooks stop raw administrator writes? **A:** No. Mongoose guards protect supported application paths. Database privileges, independent backups and stronger tamper evidence remain separate boundaries.

## 9. Financial reconciliation

**Meaning:** Reconciliation compares independently stored representations of activity: balances, committed transactions and journal entries.

**Why:** Atomic writes protect the intended service path, but historical defects, unsupported manual changes and legacy data can still cause drift. Equal global debits and credits do not alone prove correctness.

**Internals:** One snapshot verifies exact pairs, references, formats, INR currency, positive bounded amounts and source actor ownership. Each account's signed journal total is compared with its stored balance. Invalid data produces findings without reinterpretation.

**Implementation:** [reconciliation.service.js](Backend/src/services/reconciliation.service.js) returns stable issue codes, counts and integer-string totals. The system-only [router](Backend/src/routes/reconciliation.routes.js) exposes a read-only report. Each collection is capped at 10,000 records; overflow explicitly fails instead of certifying a partial scan. See [API contract](docs/reconciliation.md).

**Example:** A missing recipient credit creates pair, account and global discrepancies. A credit assigned to the wrong account can preserve global balance but fails pair and per-account checks.

**Alternatives/trade-offs:** Background jobs and incremental checkpoints scale further but need checkpoint and recovery design. Automatic repair is deferred: a mismatch does not prove which record is correct. Coordinated malicious rewrites can remain internally consistent.

**Interview Q:** Why HTTP 200 for unhealthy data? **A:** The diagnostic completed successfully and detected discrepancies. Infrastructure failure or scan overflow cannot claim a complete successful result.

## 10. Authentication, passwords and JWTs

**Meaning:** Authentication establishes the caller's identity. A JWT contains signed claims; signing establishes integrity, not encryption or continued user existence.

**Why:** Decoded, malformed, expired or deleted-user tokens must not authorize access. Password storage needs one-way verification rather than plaintext retention.

**Internals:** bcrypt hashes passwords with salt and a cost parameter. JWT verification checks the permitted signing algorithm and temporal claims. Fresh user and revocation lookups can reject otherwise correctly signed tokens.

**Implementation:** [user.model.js](Backend/src/models/user.model.js) hashes modified passwords and excludes hashes by default. [auth.controller.js](Backend/src/controllers/auth.controller.js) validates scalar credentials, normalizes email and issues bounded HS256 tokens with unique `jti`. [auth.middleware.js](Backend/src/middleware/auth.middleware.js) verifies bearer syntax, signature, algorithm, `iat`, `exp`, revocation and current user existence.

**Example:** A three-day signed token fails after expiry or user deletion. A malformed explicit Authorization header cannot fall back to a valid cookie. Registration rejects oversized bcrypt inputs and passwords below the documented minimum.

**Alternatives/trade-offs:** Opaque sessions simplify central revocation but require session storage. JWTs enable signature checks, but this app deliberately adds database checks. Returning bearer tokens in JSON means unsafe client storage still creates XSS exposure.

**Interview Q:** Why not authenticate with `jwt.decode()`? **A:** Decoding only reads claims. It does not establish that a trusted signer issued them. Verification and authorization are still required.

## 11. Authorization and least privilege

**Meaning:** Authorization decides what an authenticated identity can do. Ownership and role checks answer different questions.

**Why:** Knowing an account identifier must not permit balance access or unauthorized debits. Public registration must not let callers assign themselves the system role.

**Internals:** Protected account queries include the authenticated owner. Source debit checks actor ownership. System routes load current roles from the database rather than trusting client JSON or arbitrary role claims.

**Implementation:** [account.controller.js](Backend/src/controllers/account.controller.js) creates ordinary zero-balance accounts and limits reads to their owner. [auth.middleware.js](Backend/src/middleware/auth.middleware.js) enforces system routes. Registration whitelists credentials; supported model paths keep the system role immutable. Inaccessible source accounts use non-disclosing 404 responses.

**Example:** Alice's token cannot debit Bob's account. An ordinary user gets 403 on funding and global reconciliation. A registered user supplying `systemUser: true` does not gain that privilege.

**Alternatives/trade-offs:** A full permission policy engine accommodates more roles but is unnecessary at this stage. A consistent 404 hides account existence better than disclosing another owner's account via a specific error.

**Interview Q:** Should a system role bypass all ownership checks? **A:** No. Grant explicit capabilities. Controlled issuance and diagnostics do not imply permission to debit arbitrary ordinary accounts.

## 12. Cookies, browser boundaries and revocation

**Meaning:** Cookies are browser-managed credentials. CSRF exploits automatic credential attachment. XSS executes code in the application's origin. Logout revocation invalidates a token independently of clearing a cookie.

**Why:** Clearing one browser cookie does not invalidate a copied bearer token. Weak cookie flags and unchecked cross-origin writes broaden exposure.

**Internals:** `HttpOnly` restricts JavaScript cookie reads; `Secure` requires HTTPS transport; `SameSite=Strict` restricts cross-site attachment. Origin/fetch-site checks add a cookie-write boundary. These mechanisms do not remove all XSS or deployment risks.

**Implementation:** [auth.controller.js](Backend/src/controllers/auth.controller.js) sets environment-appropriate flags, clears matching cookie options and upserts logout revocation. [auth.middleware.js](Backend/src/middleware/auth.middleware.js) gives explicit bearer headers precedence and rejects cross-origin cookie writes. [backlist.model.js](Backend/src/models/backlist.model.js) provides TTL housekeeping; verification checks expiry independently.

**Example:** Repeated logout is safe. Reusing a revoked token fails even before its original expiry. Production cookies are Secure; local HTTP development uses the documented development mode.

**Alternatives/trade-offs:** Explicit CSRF tokens can support more complex browser flows. Current strict same-site behavior avoids introducing that new frontend contract. TTL removal is asynchronous housekeeping, not token-validity logic.

**Interview Q:** Does HttpOnly prevent all XSS actions? **A:** No. Injected same-origin code may still initiate authenticated requests. Prevent XSS and enforce authorization independently.

## 13. Dependency advisories and compatibility review

**Meaning:** An advisory identifies a known vulnerable package/version/path. Direct dependencies are declared by this application; transitive ones arrive through another package.

**Why:** Vulnerable parsing or database behavior can enter the app without a direct import. Blind forced upgrades can also break runtime assumptions.

**Internals:** npm compares the resolved graph with advisory ranges. Review additionally determines reachability, production applicability, available patches, mitigations and compatibility changes.

**Implementation:** [security-advisories.md](docs/security-advisories.md) records the four-package baseline, applicability and fixes. Express and Mongoose stayed within their major lines. Nodemailer required a deliberate reviewed major update and offline CommonJS smoke verification. The lockfile records installed versions, with an explicit Node runtime floor.

**Example:** JSON body parsing runs before authentication, so parser defects can affect anonymous traffic. A proxy advisory may require a trust-proxy configuration not currently enabled; patching removes reliance on that assumption.

**Alternatives/trade-offs:** Disabling an affected feature can mitigate exposure temporarily. Removing unused dependencies reduces maintenance but requires reviewing retained module code. A clean audit snapshot cannot prove absence of unknown vulnerabilities or production readiness.

**Interview Q:** Why document applicability after patching? **A:** It explains actual exposure, validates the selected fix and identifies future configuration changes that could affect the trust boundary.

## 14. TDD, unit testing and integration testing

**Meaning:** TDD follows an observed red test, implementation to green and refactoring with regression checks. Unit tests isolate small behavior; integration tests exercise real collaborating components.

**Why:** A test written after a change may mirror implementation rather than define the requirement. Mocked database calls cannot prove rollback, uniqueness or real concurrent behavior.

**Internals:** Specify observable acceptance conditions, verify the intended missing behavior fails, implement it and rerun. Use isolated fixtures and financial state assertions, not only response status. Failure injection targets service write boundaries without creating a public HTTP backdoor.

**Implementation:** Node's runner, Supertest and the disposable replica set test the API and real database. [auth.test.js](Backend/test/auth.test.js) preserves the original bearer regression. [auth.integration.test.js](Backend/test/auth.integration.test.js) covers session/authorization boundaries. [reconciliation.test.js](Backend/test/reconciliation.test.js) corrupts raw isolated fixtures, verifies findings and confirms no diagnostic writes.

**Example:** Reconciliation first failed for missing expected collection counts. A targeted test later exposed incorrectly healthy transaction currency; validation made it pass. Snapshot interleaving and session cleanup also have direct assertions.

**Alternatives/trade-offs:** Browser end-to-end tests become useful once a frontend exists. Property-based tests can explore broader invariants. Local tests cannot reproduce every real network outage, multi-node election or production attack.

**Interview Q:** What makes the 100-request test meaningful? **A:** Exact success/rejection counts, final balance, no negative ordinary balance, one effect per accepted key and consistent journal pairs. Report infrastructure failures separately from expected insufficient-funds rejections.

## 15. Compound indexes and query execution plans

**Learning status:** Introduced; approved project implementation in progress; requires further study and practical revision. Interview readiness requires personally reproducing an explain plan.

**Prerequisites:** JavaScript objects, database filters, sorting and the account/transaction relationship.

**Meaning/problem:** A database index is a searchable ordering of selected fields. A compound index orders several fields together. Without a suitable index, a small history page can still require scanning/sorting many transactions.

**Mechanism:** An index beginning with an account identifier can narrow to that account, then traverse a compatible timestamp/ID order. Prefix order matters: an index designed for source-account history does not automatically solve recipient-account history. The query planner chooses a plan; creating an index is not proof that it is used.

**Project:** The history design uses source and recipient indexes with `(account reference, createdAt descending, _id descending)`. Relevant files are `Backend/src/models/transaction.model.js`, `Backend/src/services/history.service.js` and the isolated history tests. Actual plan observations belong in verification documentation, not a guessed performance claim.

**Example/command:** On a disposable fixture, run the Mongoose query's `.explain('executionStats')` and inspect keys examined, documents examined, returned rows and whether an extra blocking sort appears. Compare the actual query with the intended compound index.

**Trade-offs:** Indexed retrieval can avoid a full collection scan, but each extra index consumes space and increases write/index-maintenance cost. Offset pagination may examine roughly the skipped prefix plus page size; a well-indexed keyset query seeks near its boundary and examines the next relevant rows. These are workload-dependent costs, not universal measured guarantees.

**Common mistakes:** Adding many indexes without query evidence; ignoring the recipient direction; measuring tiny fixtures and claiming production capacity; dropping correctness indexes for speed.

**Interview Q:** Why include `_id` after `createdAt`? **A:** Different transactions can share a timestamp; a unique tie-breaker makes ordering deterministic and defines an unambiguous next-page boundary.

**Resource:** [MongoDB compound indexes](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-compound/), [explain results](https://www.mongodb.com/docs/manual/reference/explain-results/).

## 16. Cursor pagination, authorization and exact statements

**Learning status:** Introduced; approved implementation in progress; personal practical revision required.

**Prerequisites:** Sorting, ObjectIds, request validation, HMAC basics and integer paise.

**Meaning/problem:** Offset pagination asks to skip a number of rows. Cursor pagination asks for rows after a previously observed ordered boundary. Cursors make large histories more manageable, but a cursor must not become an access credential.

**Mechanism:** A history cursor carries a version, last `(createdAt, _id)` tuple, upper watermark and normalized account/filter binding. A purpose-separated HMAC detects modification. Every page still checks the authenticated caller's current ownership. A valid cursor copied to another account or different filters must be refused.

**Project:** `Backend/src/services/history.service.js` and its controller/router implement bounded pages, direction/date/operation/identifier filters and safe projections. Customer responses omit idempotency fingerprints/keys and administrative reasons. Separate page requests do not hold a long-lived MongoDB snapshot; a statement uses one bounded snapshot instead.

**Example:** With equal timestamps and IDs `...03`, `...02`, `...01`, a descending two-row page ends at `...02`; the next page uses the strict tuple boundary and returns `...01`, not `...02` again. A newer insertion should not shift an offset-based page boundary into a duplicate.

**Statements:** Opening balance is the signed journal before the interval; closing balance equals opening plus interval credits minus debits. Add safe integer entries directly into BigInt, or another exact representation. Converting a rounded Number sum to BigInt cannot repair lost precision. A cap must cover all journal entries needed for the historical opening plus movements, not just visible interval rows.

**Alternatives/trade-offs:** Offsets are simple and support numbered pages, but deep offsets and concurrent inserts are awkward. Keysets favor next/previous navigation and need careful compound filters. Bounded statements may refuse very large histories; asynchronous exports require a later separately designed capability.

**Common mistakes:** Unsigned/unbounded JSON cursors; cursor authorization without ownership checks; silently changing filters; claiming separate pages are one snapshot; using today's balance as a historical opening; unsafe CSV fields.

**Interview Q:** Does signing a cursor hide its contents? **A:** No. HMAC authenticates contents; it does not encrypt them. Keep payloads minimal and never put secrets inside.

**Resource:** [MongoDB range-query pagination](https://www.mongodb.com/docs/manual/reference/method/cursor.skip/#using-range-queries), [Node crypto](https://nodejs.org/api/crypto.html).

## 17. Append-only financial and administrative audit trails

**Learning status:** Introduced; implementation underway; requires personal inspection of atomic failure tests.

**Prerequisites:** Database transactions, immutable journal entries and authentication versus authorization.

**Meaning/problem:** A financial transaction records money movement; an administrative audit event records who performed a permitted business action and why. An ordinary console log after commit can be lost, duplicated or detached from the actual action.

**Mechanism:** Insert a validated immutable audit event in the same MongoDB session as its business change. A unique logical event identity prevents a retry from creating another audit event. Keep identity and request fingerprint separate: the same actor/operation/key must find its original claim even if a conflicting request changes its payload.

**Project:** `Backend/src/models/audit.model.js` defines constrained fields and supported-path immutability; `Backend/src/services/audit.service.js` helps create/read events. Financial events join `transaction.service.js`; lifecycle events join `account-lifecycle.service.js`. Private reasons are available through authorized administrative reads, not customer history.

**Example:** If freezing an account succeeds but its audit insert fails, the transaction aborts the freeze as well. If the final response is lost after both commit, the same command key replays the existing action/event rather than freezing twice.

**Alternatives/trade-offs:** Application logs remain useful for operational diagnostics but are not a transactional audit ledger. External append-only storage or tamper-evident signatures could strengthen independent evidence, but add infrastructure and are not implemented here. Raw database administrators can bypass Mongoose hooks, so permissions/backups remain separate controls.

**Common mistakes:** Copying arbitrary request bodies into audit metadata; exposing personal or secret fields; writing audit after commit; backfilling invented evidence for old actions; including the payload fingerprint in the unique key identity.

**Interview Q:** Why can a changed payload not be part of the unique claim key? **A:** It would produce a different unique value and permit another effect. The stable key identifies the request slot; the separate fingerprint determines whether a retry agrees with the original.

**Resource:** [MongoDB transactions](https://www.mongodb.com/docs/manual/core/transactions/). See the project audit model and acceptance tests for the narrower actual guarantee.

## 18. State machines, revisions and concurrent account management

**Learning status:** Introduced; approved lifecycle work underway; requires practical revision and personally drawing the transition diagram.

**Prerequisites:** Conditions, enums, role-based access, atomic updates and MongoDB write conflicts.

**Meaning/problem:** A finite state machine defines allowed states and transitions. An account should not jump from CLOSED back to ACTIVE or be closed while it still holds money merely because a generic update endpoint accepts the fields.

**Mechanism:** The approved states are ACTIVE, FROZEN and CLOSED. A system operator can freeze/unfreeze; an owner or operator can close an active ordinary account only at zero balance. CLOSED is terminal. An expected revision rejects stale decisions; the transaction atomically updates state/revision and inserts the audit claim/event.

**Project:** `Backend/src/services/account-lifecycle.service.js` centralizes these rules instead of spreading them across controllers. `account.model.js` adds explicitly bounded settings/revision fields; account and administrative routes expose separate permission boundaries. A truly absent revision on existing version-2 data is initial zero; null/malformed values are incompatible and are not silently rewritten.

**Example:** Two clients both read revision 0. The first successful change increments it to 1. The second command, still expecting 0, returns a conflict. A transfer and freeze also write the same account document within transactions, so MongoDB forces a serial outcome or retry instead of allowing a stale ACTIVE read to bypass the later state.

**Trade-offs:** Optimistic concurrency works well when conflicts are manageable but clients must refresh/review a stale decision. Locks or long-held database transactions would add contention. A separate SUSPENDED state is omitted until it has a distinct business rule. The system issuance account is protected from ordinary lifecycle actions.

**Common mistakes:** Allowing clients to set owner/balance/kind through settings; checking balance outside the close transaction; treating missing revision as any falsy value; rejecting an already committed same-key replay because the current revision changed later.

**Interview Q:** Why is an ACTIVE predicate alone insufficient if you read it outside the transaction? **A:** Another request may freeze the account after that read. The authoritative conditional write and transaction conflict must include the account being changed.

**Resource:** [MongoDB atomicity and concurrency](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/).

## 19. Compensation, rollback, refunds and saga alternatives

**Learning status:** Introduced; approved reversal implementation underway; personally reproduce success/failure/concurrent uniqueness tests before claiming mastery.

**Prerequisites:** ACID, double-entry journals, idempotency and authorization.

**Meaning/problem:** A database rollback removes an uncommitted attempt. Once a payment commits, deleting its history is not a safe business reversal. A compensating transaction is a new linked movement that offsets the old movement while preserving the original evidence.

**Mechanism:** For a full ordinary transfer A→B, a system-authorized reversal derives B→A and the exact same amount from the original. Both accounts must satisfy the approved active/ordinary rules and B must still have funds. A partial refund, reversal of issued funds or reversal-of-reversal is outside this bounded workflow.

**Project:** `transaction.service.js` supplies the atomic conditional balances/paired journal path; transaction records gain immutable reversal lineage; `reconciliation.service.js` verifies exact inversion and authorizing audit evidence. A reversal-only unique `reversalOf` index admits one compensation per original while excluding ordinary rows without that field. Original `status` remains COMPLETED; history derives reversal state from the linked compensation.

**Example:** A sends 10000 paise to B. Reversal inserts a separate B debit and A credit of 10000, plus its own transaction/audit. If B has spent those funds, the reversal returns insufficient funds and creates no partial compensation; ordinary overdrafts are never the fallback.

**Concurrency/retry:** Same key/payload returns the same committed reversal. Different keys racing for the same original produce one committed compensation, with the other reporting already reversed. Check a committed scoped key before current-state/duplicate-original rejection, so an uncertain-response retry remains safe.

**Alternatives/trade-offs:** A refund is a separate business obligation and may differ from reversing the original. Distributed sagas coordinate steps across services through compensations and often involve eventual consistency; this project has one authoritative transactional database, so introducing a saga engine would add unnecessary complexity. Reconciliation checks consistent lineage; it does not automatically decide how to recover frozen/closed or insufficient-funds cases.

**Common mistakes:** Editing the original to REVERSED despite immutability; accepting client reversal amounts/accounts; using a version-only partial unique index that also indexes missing references; weakening ordinary ownership checks to support administrative reversal; reading audit authorization outside the reconciliation snapshot.

**Interview Q:** Does compensation erase the first transaction? **A:** No. It creates another committed business event. Both remain auditable and statement movements show the two effects.

**Resource:** [MongoDB transaction guarantees](https://www.mongodb.com/docs/manual/core/transactions/), [project reversal design](docs/superpowers/specs/2026-12-05-banking-milestones-4-11.md).

## 20. Git branches, remotes, authors and committers

**Learning status:** Introduced and exercised in the repository; requires personal command-line revision. Implementation work does not imply Git proficiency.

**Prerequisites:** Files, snapshots, terminal commands and the difference between a local machine and GitHub.

**Meaning/problem:** A commit is an identified snapshot/history object; a branch is a movable name for a commit. A remote is a named repository URL. `origin/main` is a locally cached remote-tracking ref, not a live view of GitHub until fetched.

**Mechanism/project example:** During this investigation, `git ls-remote` showed GitHub `main` had advanced to merge commit `ef663fc`, while local `origin/main` still pointed to `83da722`. `git fetch origin` refreshed the tracking ref without changing working files. The new main tree matched the feature tree, but its history included the merge. Compare refs and ancestry, not only files.

**Identity:** The author records who originally created a change; the committer records who created/applied the commit object. Their dates/identities can differ after certain workflows. GitHub login attribution is a separate association based on commit metadata. The active repository's configured identity comes from `.git/config`; a global config change would affect other projects and was not performed.

**Commands:** `rtk git remote -v`, `rtk git branch -vv`, `rtk git fetch origin`, `rtk git ls-remote --heads origin`, `rtk git log --format="%h | %an | %ae | %cn | %ce"`, `rtk git config --show-origin --get user.email`.

**Alternatives/trade-offs:** A repository-local confirmed email is appropriate when one project needs a different identity; a GitHub-provided noreply address can protect email privacy. Never guess the correct email or rewrite published history just to alter a graph. Commit identity is public metadata, not an authentication token.

**Common mistakes:** Assuming a successful push means merged; reading stale remote refs; confusing authenticated pusher with original author; changing global configuration for one project; force-pushing history to manufacture activity.

**Interview Q:** Does fetch merge code? **A:** No. Fetch downloads objects and updates remote-tracking refs. Applying those changes to the current branch is a separate operation with its own review requirements.

**Resource:** [Git remote documentation](https://git-scm.com/docs/git-remote), [Git configuration](https://git-scm.com/docs/git-config).

## 21. Pull requests, normal merges and squash merges

**Learning status:** Introduced; existing PR #1 merge verified. Requires practical review; this session's new PR status is recorded separately after verification.

**Prerequisites:** Branch ancestry, commits, diffs and automated tests.

**Meaning/problem:** A pull request proposes changes from a head/compare branch into a base branch. It provides a review/check boundary. It does not merge code merely by existing or by being pushed.

**Mechanism/project example:** PR #1 used base `main` and head `feat/banking-milestones-4-11`; it was merged between sessions at `ef663fc`. Its merge commit has the old main and feature tips as parents, preserving the individual engineering commits. This was verified from GitHub API and local ancestry, not inferred from a branch name.

**Trade-offs:** A normal merge keeps branch topology and individual commits. Squash merge creates one combined commit in the base, giving a simpler base history while discarding those individual commit identities from that ancestry. Rebase workflows create a linear history but can create new commit identities. Repository policy and reviewability determine the choice, not a desired contribution count.

**Commands:** `rtk git log --oneline --all --decorate`, `rtk git branch -r --contains <commit>`, `rtk proxy gh pr view <number>`, and the verified comparison URL in [the contribution report](docs/github-contributions.md). Use a body file for multiline PR descriptions to preserve exact text safely.

**Common mistakes:** Choosing outdated `main` as a development starting point; opening a PR against the wrong base; merging without financial/security regression; claiming deployment from a merge; treating an API-token permission failure as permission to bypass protection.

**Interview Q:** Can two branches have identical files but different history? **A:** Yes. The investigation found exactly that: the default branch had a merge commit in addition to the feature history, while both trees were identical.

**Resource:** [GitHub merge methods](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/about-merge-methods-on-github).

## 22. GitHub contribution attribution and evidence

**Learning status:** Introduced and investigated with real authorized API evidence; personally verify the report and relevant profile entries.

**Prerequisites:** Commit author metadata, remote/default branch and pull-request ancestry.

**Meaning/problem:** A push proves that objects reached a remote ref. Contribution credit has additional eligibility requirements; a feature-only push need not appear as a commit contribution yet.

**Project evidence:** The [investigation](docs/github-contributions.md) confirms that the requested published commits map to the intended GitHub account, PR #1 has merged into the verified default branch, and the contribution API already counts this repository's activity. The exact findings are a dated snapshot, not a promise about a browser's rendering or future counts.

**Verification:** Inspect `git config --show-origin`, commit author/committer metadata, live remote refs, default-branch metadata, commit API `author.login`, PR merge fields and contribution API evidence. Never infer association solely from a matching display name. If association is not verifiable, compare the exact commit email with the user's confirmed GitHub settings rather than inventing an address.

**Trade-offs/mistakes:** Website refresh/processing time can differ from API observation. Legitimate engineering history must remain intact; artificial commits, timestamp manipulation or force-push rewriting are not remedies. A confirmed attributed commit needs no speculative identity change.

**Interview Q:** What are the separate claims in “committed, pushed, merged and deployed”? **A:** They describe different observable states: a local history object, a remote ref, inclusion in the base branch, and running application delivery to an environment. Each needs separate evidence.

**Resource:** [GitHub profile contribution criteria](https://docs.github.com/en/account-and-profile/reference/profile-contributions-reference), [missing contribution troubleshooting](https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/troubleshooting-missing-contributions).

## 23. React state, TypeScript contracts and accessible financial interfaces

**Learning status:** Implemented and locally verified: 14 unit/component tests and 2 real Edge browser tests passed. Requires personal practical revision; this is not a claim of cross-browser or screen-reader certification.

**Prerequisites:** JavaScript promises, HTTP/cookies, semantic HTML, CSS layout, React props/state/effects, TypeScript unions and the existing authorization/idempotency rules.

**Problem and mechanism:** A banking screen must represent loading, failure, review, uncertain outcome and committed outcome explicitly. TypeScript helps express the expected shape of those states but does not validate an untrusted server response automatically. Rendering should remain pure; reads synchronize through effects with cleanup, while a confirmed payment is a user event. Associated labels, keyboard focus and live error/status announcements let users understand the same workflow without relying on color alone.

**Implemented choice:** `Frontend/` uses React/TypeScript/Vite, a small router, a typed same-origin API client and current identity from `/auth/me`. HttpOnly cookies remain outside JavaScript credential storage. Backend permissions are authoritative. Forms convert rupee text lexically to integer paise; they never multiply a floating-point rupee number by 100. Transfer review precedes confirmation, and an uncertain response retains an actor/payload-bound key for explicit retry. Pending intent is component memory and does not survive navigation/reload.

**Failure example and TDD:** An old account request can resolve after a newer request. Aborting transport alone is insufficient if a promise has already progressed. A failing regression reproduced old data replacing the current account; the resource hook now checks the aborted signal before applying successful data and clears old results when loading a new resource. Reproduce this test and explain why the error branch also needs cleanup.

**Testing choices:** Pure money/key/API tests cover edge rules cheaply; component tests check accessible binding/resource state; actual Edge tests use the real API and disposable replica set. The browser suite intentionally loses a response after commit, retries the same key and checks the original identity and exact balances. Mocked success messages alone would not prove financial effects.

**Pitfalls/trade-offs:** A hidden admin link is not authorization. A disabled button is not concurrency control. Displaying a timeout as a definite failed payment is unsafe. Browser storage of tokens expands the impact of script injection. Overusing global state creates stale copies of authoritative balances; reloading everything blindly can erase an uncertain request key. A prettier screenshot cannot establish accessibility or financial correctness.

**Interview Q:** Why can an aborted fetch still require a state guard? **A:** Cancellation and promise completion can race; cleanup must prevent a result belonging to an obsolete resource from changing current state. **Q:** Does TypeScript make JSON safe? **A:** No. Runtime boundaries still validate response shapes, errors and money.

**Practice:** Run `rtk npm test` and `rtk npm run test:e2e` from `Frontend`; trace session restoration, manually use keyboard-only navigation, and explain the post-commit response-loss test. See [frontend evidence](docs/frontend.md), [React effects](https://react.dev/learn/synchronizing-with-effects), [TypeScript narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html) and [WAI form labels](https://www.w3.org/WAI/tutorials/forms/labels/).

## 24. Performance experiments, percentiles and query evidence

**Learning status:** The isolated benchmark harness and its real HTTP smoke test are implemented. Consult [performance.md](docs/performance.md) and dated reports for the actual baseline/after results; this guide does not invent a speedup. Requires practical measurement and interpretation.

**Prerequisites:** HTTP request lifecycles, asynchronous concurrency, MongoDB indexes/explain, transaction retries, basic statistics and the distinction between correctness and speed.

**Problem and mechanism:** Throughput counts work per interval; latency measures elapsed time per request. A mean can hide a long tail, so the harness records nearest-rank p50/p95/p99, outcome/status distributions and per-route results. Failed requests remain in latency samples. Increasing clients can raise throughput, then contention or resource saturation can raise latency and errors. A fast rejection is not a successful financial commit.

**Implemented choice:** `Backend/benchmark/` starts a separate owned API process and temporary replica set with fictional fixtures and runtime-only secrets. It rejects arbitrary target/URI options. The bounded mixed workload includes balance reads, populated/empty indexed history and unique one-paise transfers. Warm-up is separate; the final drain and reconciliation compare acknowledged new payments with actual committed rows and require no negative ordinary balances. Artifacts record environment/source fingerprints, dataset, CPU/RSS boundaries and actual query plans. Backend-process CPU excludes MongoDB and load-generator CPU; RSS is not total system memory.

**Experiment design:** Compare identical client/duration/seed/repetition settings in a quiet window. Preserve raw before/after outcomes, not only the best p95. A source hash distinguishes an uncommitted code change from the same Git HEAD. Explain counters show examined keys/documents, returned rows and blocking sorts; index presence alone does not prove the planner used it. Instrumentation for query counts runs outside measured latency intervals.

**Pitfalls/trade-offs:** Closed-loop clients wait for responses, so they can underrepresent an externally arriving overload. Short local samples, warm caches, background jobs and a shared laptop limit generalization. Tiny query savings need not produce stable p99 gains. Bundle gzip size is a transfer-size observation, not measured render time. Larger pools can increase database contention rather than fix slow queries. Do not weaken transactions, conditional balances or reconciliation to improve RPS.

**Interview Q:** Can higher RPS and worse p95 both be correct? **A:** Yes; more parallel work may increase completions while individual requests wait longer. **Q:** Why count committed records after load? **A:** Responses and transport outcomes can disagree with database commits, especially after lost acknowledgements.

**Practice:** Read one raw report, calculate a nearest-rank percentile by hand, inspect an actual execution plan, and explain one result without claiming production capacity. Resources: [MongoDB explain](https://www.mongodb.com/docs/manual/reference/explain-results/), [Node process CPU](https://nodejs.org/api/process.html#processcpuusagepreviousvalue), [Node HTTP](https://nodejs.org/api/http.html).

## 25. Redis atomic limits, transactional outbox and BullMQ delivery

**Learning status:** Integrated with the actual application: financial outbox append, model/index initialization, notification/job route mounting and limiter startup/shutdown are wired. Six real Redis tests passed in about 15.14 seconds, exercising Lua concurrency/expiry/store failure, duplicate jobs, queue-loss recovery, retry/terminal failure, the receipt-commit/queue-ack crash gap and stalled-worker replacement. Both actual-app route tests and the full 125-test host suite passed. Redis reconnect review is ongoing; consult [workers.md](docs/workers.md) and current verification reports for the final accepted boundary. Requires personal practical revision.

**Prerequisites:** ACID, transaction callback retries, unique indexes, idempotency, process crashes, TTLs and asynchronous promises.

**Two separate responsibilities:** Redis supports bounded authentication admission and background work coordination. It is not the financial balance authority. Authentication uses one Lua script to increment and expire both IP and normalized-identity counters atomically. HMAC-derived keys avoid putting raw email/IP strings into Redis keys. This reduces disclosure but does not make low-entropy identities anonymous if the hashing secret is compromised. The configured limiter rejects attempts over the window with 429 and `Retry-After`; Redis failure returns 503 rather than quietly disabling admission protection.

**Outbox mechanism:** MongoDB cannot atomically commit an external Redis enqueue with a payment. Therefore the financial transaction also creates a durable `financial-<transactionId>` outbox event. A relay conditionally leases eligible events and publishes only `{eventId}` to `financial-notifications` with the event ID as the BullMQ job ID. It records dispatch state, bounded attempts and retry/backoff timing. If a process dies between publish and acknowledgement, delivery may repeat. Stable job IDs help queue deduplication, but retained job history is bounded and cannot be the final correctness boundary.

**Idempotent consumer:** The worker reads the Mongo event, creates recipient in-app notifications under a unique `(eventId, recipient)` index, and marks completion in one Mongo transaction. A replay returns completed state rather than creating a second receipt. Worker delivery does not debit, credit or reverse money. Eligible recipients are current ordinary-account owners captured in the committing event, with duplicate owners collapsed. No password, token, private reason, database URL or financial payload belongs in a queue job. This implementation delivers in-app receipts, not email/SMS.

**Recovery and alternatives:** Lease expiry permits another relay to retry abandoned work. Exponential retry/backoff avoids a tight outage loop; bounded terminal failure must be visible to operators rather than retried forever. A worker crash after receipt commit can cause a repeated job, which the Mongo boundary handles. Redis AOF supports queue persistence but does not replace the Mongo outbox. Direct after-commit enqueue loses events on a crash; sending external effects in the financial retry callback can duplicate them. An external provider would additionally require provider-side idempotency and a separately designed reconciliation workflow.

**Operational choices/pitfalls:** The shared Redis store uses `noeviction`; losing queue keys under cache eviction is unacceptable. Producer retries are bounded; workers can reconnect for long-lived processing. Concurrency is bounded and shutdown drains within a deadline. Default auth limits are 10 attempts/60 seconds with explicit `redis|disabled` modes; production defaults to Redis. A limiter needs careful trusted-proxy/IP configuration before real deployment. Never flush a shared Redis database during tests or treat a queue receipt as proof of financial reconciliation.

**Interview Q:** Is this exactly-once message delivery? **A:** No. Publication/processing can repeat; unique transactional receipt writes make the supported database effect idempotent. **Q:** Why have both job IDs and a Mongo unique index? **A:** Queue deduplication has retention/failure boundaries; durable database uniqueness protects repeated delivery beyond them.

**Practice:** Trace crash points before/after enqueue and receipt commit; predict which data survives each crash. Reproduce real Redis outage/restart and competing-worker tests only in the owned isolated harness. Resources: [Redis Lua](https://redis.io/docs/latest/develop/programmability/eval-intro/), [Redis persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/), [BullMQ production guidance](https://docs.bullmq.io/guide/going-to-production), [BullMQ idempotent jobs](https://docs.bullmq.io/patterns/idempotent-jobs).

## 26. Docker images, Compose networking, readiness and durable volumes

**Learning status:** Dockerfiles/Compose topology are implemented and application images have actually built. The user verified Docker Desktop/WSL2 execution; full multi-service workflow and restart-persistence acceptance is in progress, not yet claimed complete. Actual commands/build/start/workflow/restart results belong in [docker.md](docs/docker.md) and the dated verification report. CI/CD remains excluded.

**Prerequisites:** Processes, ports, DNS, Linux filesystem permissions, environment variables, MongoDB replica sets, Redis persistence and the difference between source, build artifacts and runtime data.

**Mechanism and project choices:** An image contains reproducible filesystem layers and startup metadata; a container is a process instance with writable runtime state. Multi-stage frontend building keeps Node build tools out of the static Nginx runtime. The backend image runs the existing modular monolith as API, relay or worker commands; separate processes do not make these separately owned microservices. Exact lockfiles/base-image digests improve reproducibility, but still require periodic security updates and rebuilding.

Compose gives services a private network with DNS names such as `mongo`, `redis` and `api`. Within a container, `localhost` means that container, not the Windows host or another service. Only the frontend publishes a loopback web port by default; its `/api` proxy preserves browser same-origin cookies. MongoDB starts with `bankRs`; a one-shot initializer waits for a writable primary without seeding users/money or rewriting existing records. A successful TCP/ping check alone does not prove transaction readiness. `depends_on` health conditions sequence startup; services still need to handle later dependency failure.

Named volumes preserve Mongo data/config and Redis AOF across container recreation. Container writable layers are not a database backup. Redis `appendfsync everysec` has a different crash durability boundary from synchronous persistence; Mongo outbox intent remains independently durable. Nonroot app runtimes, read-only filesystems, bounded tmpfs/resources and graceful stop deadlines reduce accidental writable scope but do not constitute production hardening. Runtime secrets must stay outside source/build contexts and client bundles.

**Verification boundary:** `docker compose config` validates rendered configuration, not functioning containers. Build success does not prove writable-primary readiness, app authorization or persistence. Acceptance must exercise frontend/API/database/Redis/relay/worker communication, real financial workflows, duplicate retries and reversal/reconciliation, then restart appropriate services and confirm synthetic sentinel state remains. The isolated test profile owns a different test project and disposable replica-set harness; never point tests at the persistent developer database.

**Pitfalls/trade-offs:** A one-member replica set enables transactions but lacks redundant failover. Local unauthenticated private database/Redis services are an educational topology, not a public deployment. `down`/`stop` and `down -v` have different data consequences; deleting volumes/pruning is not part of normal launch or authorized verification. WSL2 availability and Docker CLI version do not guarantee the daemon is reachable from every execution environment. Image scans and health checks do not replace backups or application integrity tests.

**Interview Q:** Why does a container restart preserve data only sometimes? **A:** Data in a retained volume survives; data confined to a discarded container layer does not. **Q:** Why not simply wait five seconds before API startup? **A:** Startup duration varies; readiness should test the required state and fail clearly within bounds.

**Practice:** Draw the service/port/volume map, explain exactly where each secret and financial record lives, inspect `compose.yaml` without printing resolved secrets, and rehearse non-destructive stop/restart using the Docker runbook. Resources: [Docker multi-stage builds](https://docs.docker.com/build/building/multi-stage/), [Compose networking](https://docs.docker.com/compose/how-tos/networking/), [Compose readiness](https://docs.docker.com/compose/how-tos/startup-order/), [Docker volumes](https://docs.docker.com/engine/storage/volumes/).

## 27. CI workflows, runners and trust boundaries

**Prerequisites:** Git/PRs, lockfiles, exit codes, Docker and the test pyramid. CI runs repeatable acceptance on fresh runners so changes do not depend on a developer's installed services or ignore failed commands. Workflow events schedule jobs with bounded lifetimes and explicit token permissions; passing CI is not production availability.

**Project/files:** `.github/workflows/ci.yml` has frontend and platform jobs; `scripts/ci/run-platform.js` executes owned Mongo/Redis and complete Compose/browser acceptance. `Backend/eslint.config.js` checks CommonJS correctness; `Backend/test/ci-policy.test.js` verifies trust boundaries. Commands: `rtk npm run lint`, `rtk npm run check:ci` from Backend; `rtk proxy gh run list` and `rtk proxy gh run view <id>` for hosted evidence.

**Internals/trade-offs:** Disposable Ubuntu runners avoid long-lived privileged self-hosted machines for untrusted PRs. Lockfile installs and full-SHA external action pins identify dependencies/code. Each nonzero gate fails its job; only controlled publication receives package-write permission. Local green, pushed source and hosted green are separate claims. `continue-on-error`, `|| true`, privileged PR events and inherited registry secrets can create unsafe false confidence.

**Interview/practice:** Why can repository-admin metadata coexist with a403 on an Actions endpoint? Token scopes are separate from repository roles. Why forbid privileged PR checkout? Untrusted code can steal credentials. Deliberately fail a synthetic policy test and trace the commit-to-run identity. Resource: [GitHub secure use](https://docs.github.com/en/actions/reference/security/secure-use).

## 28. Dependency caches, artifacts and automated secret checks

**Prerequisites:** Hashes, npm lockfiles and source/build/runtime separation. A cache reuses reconstructable downloads for speed; an artifact preserves a deliberate output of one run. Neither is a database backup. CI keys npm caches by OS/runtime/lockfile and stores frontend static output, credential-free summaries/screenshots and short-lived tested-image archives separately.

**Implementation/commands:** `.github/workflows/ci.yml` selects artifact paths/retention. Traces/storage/login bodies, tokens, environment files and database dumps are excluded. `scripts/ci/scan-secrets.js` reports only file/line/rule for high-confidence key/token/credential-URL patterns; synthetic adversarial tests contain no real credential. `scripts/ci/workflow-policy.js` checks pinning, permissions, events, timeouts and failure masking. Run `rtk proxy node scripts/ci/scan-secrets.js`, `rtk proxy node scripts/ci/workflow-policy.js`, and `rtk proxy node --test Backend/test/ci-policy.test.js`.

**Trade-offs/mistakes/interview:** A conservative scanner cannot prove absence of every encoded/novel secret. A real leak needs revocation, not log removal alone. Hidden-file exclusion can omit intended image archives; broad inclusion can leak Git/config data, so explicitly selected paths matter. Why checksum an artifact? It detects changed bytes; access control/provenance still identify the trusted producer. Practice comparing cache invalidation and artifact retention. Resources: [artifacts](https://docs.github.com/en/actions/how-tos/writing-workflows/choosing-what-your-workflow-does/storing-and-sharing-data-from-a-workflow), [caching](https://docs.github.com/en/actions/using-workflows/caching-dependencies-to-speed-up-workflows).

## 29. Verified container delivery and compatible rollback

**Prerequisites:** Image manifests/config digests, Git identity, CI trust and schema compatibility. Continuous delivery produces verified release candidates; deployment changes a running environment. `.github/workflows/delivery.yml` manually reuses complete verification before a narrowly privileged GHCR job. `scripts/ci/publish-images.js` validates event/repository/ref/SHA, archive checksum and image revision labels, uses ephemeral token authentication through stdin, and records SHA tags/digests. No cloud deployment is included.

**Mechanism:** API/relay/worker share one backend image; frontend has another. Verification archives the exact tested images; publication loads them rather than rebuilding different bytes. Full-SHA tags identify source; digest references identify content. Existing mismatched immutable tags fail; identical retries are allowed. Commands and release checklist are in [CI/CD](docs/ci-cd.md): dispatch delivery with `gh workflow run` and inspect manifests with `docker manifest inspect`, using rtk prefixes in this workspace.

**Trade-offs/mistakes/interview:** Image artifacts cost storage but close the later-rebuild gap. A push is not deployment, and image rollback is not database rollback. Old code unable to read reversal/outbox records is not compatible merely because it once passed tests. Preserve volumes and require read-only reconciliation; never automatically restore/repair data. Why a short-lived GITHUB_TOKEN? It reduces long-lived credential exposure. Can one image support several services? Yes: reviewed API/relay/worker commands share an artifact. Practice tracing sourceSHA→run→archive checksum→registry digests and reviewing rollback compatibility. Resource: [container publication](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images).

## 30. Kubernetes architecture and reconciliation controllers

**Learning status:** Introduced/proposed implementation under the explicitly approved [combined design](docs/superpowers/specs/2026-12-06-kubernetes-observability.md) and [plan](docs/superpowers/plans/2026-12-06-kubernetes-observability.md). The user granted consolidated approval on2026-12-06; no repeat gate remains. No cluster deployment or runtime result is claimed by these learning entries. Topics30–37 supplement Docker/CI topics26–29 rather than replacing them.

**Prerequisites/problem:** Understand Linux processes, containers, DNS, declarative configuration and the existing Compose architecture first. An orchestrator repeatedly compares declared desired state with observed state: if a Deployment needs two API pods and one disappears, its controllers arrange a replacement. This solves process placement and recovery, not application-level duplicate-payment prevention.

**Internals:** The API server authenticates/authorizes requests and exposes cluster objects. etcd stores cluster control-plane state; it is not the banking Mongo database. The scheduler selects nodes for unscheduled pods using resource/placement constraints. Controller-manager loops reconcile resources such as Deployments and ReplicaSets. Each node's kubelet works with its container runtime to run assigned pods and report status. Cluster DNS and Service networking provide discovery/routing. A control-plane outage and a bank database outage are different failure domains; a restarted pod has a new identity even when a Service retains its name.

**Proposed project:** A single owned kind node, running inside Docker, keeps the experiment local without enabling another global Windows Kubernetes installation. Proposed `k8s/base/` resources reuse the existing frontend/API/Mongo/Redis/relay/worker architecture. Existing `kubectl` and Kustomize avoid an additional package manager. One node shares laptop CPU/disk/memory: it cannot demonstrate redundant node failover or production-grade high availability. The runtime/version/resource decision belongs in the design and current verification, not a resume claim based on YAML.

**Commands/practice:** After approval and creation of an owned context, inspect with `rtk proxy kubectl --kubeconfig <private-path> cluster-info`, `get nodes`, and `get pods -n <owned-namespace>`. Explain the flow from applying an API Deployment to a kubelet starting its pod. Do not print the kubeconfig or modify the user's existing context to make examples work.

**Interview Q:** Does Kubernetes make a transfer exactly once? **A:** No; restarted/concurrent API requests still require the existing scoped idempotency and Mongo transaction boundaries. **Q:** Is etcd the application database? **A:** No; it stores Kubernetes object/control-plane state. **Resource:** [Kubernetes components](https://kubernetes.io/docs/concepts/overview/components/), [kind quick start](https://kind.sigs.k8s.io/docs/user/quick-start/).

## 31. Kubernetes workloads, configuration and least privilege

**Learning status:** Proposed, not yet implemented/runtime verified. **Prerequisites:** Topic30, process lifecycle, image identity, least privilege and configuration/secrets separation.

**Objects and purpose:** A Pod is the scheduled unit containing one or more colocated containers. A ReplicaSet maintains a replica count for a matching pod template. A Deployment manages ReplicaSets and rolling stateless releases. A StatefulSet provides stable ordinal/pod identity and storage associations for stateful processes. A Job runs finite work to completion. A Namespace organizes/scopes many resources but is not by itself a proven network security boundary. A ServiceAccount identifies a pod to the Kubernetes API; RBAC Roles/RoleBindings grant selected operations.

**Proposed project mapping:** `k8s/base/` would use Deployments for frontend/API/relay/workers, StatefulSets for Mongo/Redis, and a bounded Mongo initialization Job. API/worker replicas share the same JWT configuration and Redis namespace. Mongo initialization only establishes the new owned replica set; fictional issuer bootstrap is separate, explicitly opted in and refuses occupied data. A ConfigMap contains nonsecret role/service settings. Runtime-generated Secrets hold JWT/metrics/Grafana credentials and are applied through stdin; no secret value belongs in rendered examples, committed YAML, image layers or captured reports.

**Security mechanism/trade-offs:** Secret base64 encoding is not encryption. Access to the API, backing storage, pod environment or mounts still determines exposure. Application service accounts should not mount API tokens when no API call is required. Nonroot application users, dropped capabilities, no privilege escalation and bounded writable temporary paths reduce privilege. A namespaced monitoring exporter may receive limited read access; the bank itself does not need cluster-admin. The proposed kind CNI must not be described as enforcing NetworkPolicies unless that capability is actually verified.

**Commands/practice:** Read `get deployments,replicasets,statefulsets,jobs -n <owned-namespace>` and `describe deployment/api`; inspect object names/status rather than Secret contents. Draw ownership edges Deployment→ReplicaSet→Pod and explain why manually recreating a missing API pod is unnecessary once the controller works.

**Interview Q:** Why not run Mongo as an ordinary replicated Deployment? **A:** Arbitrarily interchangeable identity/storage does not satisfy its stateful replica-set requirements. **Q:** Does a Secret remove the need for access control? **A:** No; authorized readers can retrieve its value. **Resources:** [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/), [StatefulSets](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/), [Secrets](https://kubernetes.io/docs/concepts/configuration/secret/).

## 32. Persistent volumes, storage ownership and financial durability

**Learning status:** Proposed; runtime provisioner/PV retention/pod-recovery behavior must be tested after approval. **Prerequisites:** Mongo replica sets, Redis AOF/outbox topic25, filesystem mounts and Docker persistence topic26.

**Mechanism/problem:** A PersistentVolume represents storage capacity; a PersistentVolumeClaim requests it. A StorageClass selects provisioning behavior and reclaim policy. StatefulSet claim templates associate stable claims with stateful replicas. `Retain` and StatefulSet claim-retention settings protect storage from certain object-lifecycle changes, but they do not make storage replicated or backed up. A local path inside a kind node still depends on that node container and host disk.

**Proposed implementation:** Mongo and Redis receive separate claims through `k8s/base/`; stable Mongo DNS and `bankRs` preserve multi-document transactions. The initialization Job must wait for a writable primary, not just an open TCP port. Redis AOF supports operational queue persistence; Mongo outbox remains the durable notification-intent boundary. No installer/test script may delete namespaces/PVCs/PVs/clusters or reinterpret existing records. Actual storage-class/reclaim policy, claim binding, mounted volume identity and persistence after owned pod replacement must be recorded in the verification report.

**Example and trade-offs:** A replacement Mongo pod should reattach its existing claim and retain synthetic account balances/journal. That demonstrates a pod lifecycle boundary. Deleting the local cluster/node is a different, potentially destructive event and is outside ordinary verification. A one-member Mongo replica set supports transactions but lacks redundant failover. More StatefulSet replicas do not automatically configure a valid Mongo replica set or Redis replication. A retained PV is not a tested independent backup or disaster recovery strategy.

**Commands/practice:** Inspect `rtk proxy kubectl --kubeconfig <private-path> get pvc -n <owned-namespace>`, `get pv`, and `describe pvc <owned-claim> -n <owned-namespace>`. Before a permitted recovery drill, record claim UID/binding and synthetic state; compare them afterward. Never solve a failed bootstrap or Pending PVC by deleting financial storage.

**Interview Q:** Will every pod restart preserve its data? **A:** Only the data stored on correctly retained/re-attached storage; an ephemeral writable layer is different. **Q:** Why is `Retain` not high availability? **A:** It controls reclamation, not replication or failover. **Resource:** [Persistent volumes and reclaim policy](https://kubernetes.io/docs/concepts/storage/persistent-volumes/).

## 33. Service discovery, local access and health probes

**Learning status:** Proposed. **Prerequisites:** DNS/TCP/HTTP, topic26's actual Nginx stale-address failure, and the distinction between process health and database readiness.

**Networking mechanism:** A ClusterIP Service offers a stable virtual endpoint/selector while its ready backing pod IPs change. Endpoint information connects that Service to eligible pods. A headless Service exposes backing addresses through DNS rather than one load-balanced virtual IP. The proposed frontend sends API traffic to the API Service; Mongo uses stable StatefulSet DNS. The Compose-specific Docker resolver address is not a portable Kubernetes resolver setting. Kubernetes requires its own frontend ConfigMap/proxy configuration.

**Access choice and alternatives:** The local design uses loopback-only owned `kubectl port-forward` processes instead of a public load balancer or ingress controller. An Ingress describes HTTP routing but requires a compatible controller; an Ingress YAML file alone does not provide a reachable website. Introducing an ingress controller, TLS certificates or a service mesh is not justified merely to show another technology. Namespaces and private Service types do not replace a deliberate security boundary.

**Probe roles:** A startup probe allows bounded initialization before regular health enforcement. Readiness decides whether a pod should receive Service traffic. Liveness detects a stuck/dead local process and may restart it. If every liveness check treats a downstream Mongo outage as process death, healthy APIs can enter a restart storm while the dependency is still broken. Proposed API readiness includes Mongo/shutdown state; liveness checks its process/listener. Mongo primary readiness and Redis ping are separate dependency checks. Graceful termination should stop admission and drain existing requests before closing Mongo/Redis/metrics.

**Commands/practice:** Inspect `get services,endpointslices -n <owned-namespace>` and `describe pod <owned-pod>`. A future authorized `port-forward --address 127.0.0.1 service/frontend 8080:8080` is local access, not public deployment. Explain what should happen to a pod's Service membership when readiness fails, and why a successful ping cannot certify ledger reconciliation.

**Interview Q:** Why might a healthy proxy still return502? **A:** It may have a stale/incorrect upstream or no ready endpoints; process liveness alone does not prove end-to-end communication. **Resources:** [Services](https://kubernetes.io/docs/concepts/services-networking/service/), [probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/), [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/).

## 34. Resources, replication, rolling releases and Kustomize

**Learning status:** Proposed; HPA is evaluated and initially deferred in the design, not implemented. **Prerequisites:** CPU/memory accounting, graceful shutdown, idempotency, readiness and topic29's compatibility-aware rollback.

**Resource mechanism:** Requests influence placement/reserved scheduling capacity; limits bound permitted usage with CPU throttling and possible memory termination. A declared replica count does not create new physical capacity on a laptop. The proposed budget starts API/worker at two replicas each, relay/frontend/Mongo/Redis at one, and checks real Docker/node headroom before monitoring is added. No pruning of existing data or closing user programs is an approved resource strategy.

**Scaling and release behavior:** The API Service can route to ready replicas; multiple worker processes can claim independent BullMQ jobs. Neither substitutes for scoped financial keys, conditional balances, durable outbox leases or unique recipient receipts. An authorized2→3→2 drill must prove which API replicas served requests and preserve exact financial effects/receipts. Deployment rolling updates create a new ReplicaSet; `maxUnavailable:0` and bounded surge trade spare capacity for availability. Rollback changes application templates/images, not financial history. Both revisions must understand current reversal/outbox data.

**HPA evaluation:** Horizontal Pod Autoscaling adjusts replicas from supported metrics and policy. It requires usable metric signals and resource requests; CPU may be a poor scaling signal when a single Mongo node/contended accounts are the bottleneck. This local design first demonstrates measured manual scaling rather than adding metrics-server/HPA manifests with no meaningful acceptance. HPA remains a future evaluated option, not a claimed capability.

**Configuration choice:** Plain base manifests plus Kustomize overlays make environment differences reviewable without a new templating/chart dependency. Helm becomes useful when reusable packaging/versioned chart composition warrants it; it is not required for this one educational app. Proposed `k8s/base/` and monitoring overlays should render deterministically with `rtk proxy kubectl kustomize <owned-overlay>` before API-server dry run/apply. Rendered secrets must not be printed.

**Commands/interview:** After approval, `scale deployment/api --replicas=3`, `rollout status deployment/api`, `rollout history deployment/api`, and `rollout undo deployment/api` are meaningful only with the explicit owned context/namespace and compatible revisions. Q: Why can three replicas be slower? A: more concurrent work can increase shared database contention. Q: What does rollback not undo? A: committed business records and incompatible schema changes. **Resources:** [resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/), [HPA](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/), [Kustomize](https://kubernetes.io/docs/tasks/manage-kubernetes-objects/kustomization/).

## 35. Observability signals, structured logs and privacy

**Learning status:** Introduced/proposed for Milestone13 under the approved design; instrumentation and runtime verification remain pending. **Prerequisites:** HTTP lifecycle, asynchronous retry/outbox behavior, operational versus financial truth, and the existing stable-code error handling.

**Meaning/problem:** Monitoring answers defined questions such as whether the API is reachable. Observability uses emitted evidence to investigate system behavior. Logs describe individual events, metrics aggregate numeric observations over time, and traces represent causally related spans. A running dashboard without real observations is not proof of monitoring. More telemetry can create privacy, latency and storage problems unless its boundaries are designed.

**Proposed files/mechanism:** A small `Backend/src/observability/` module group would own strict JSON logging, one registry per process, HTTP instrumentation and a separate protected metrics listener. Existing `src/app.js`, `server.js`, worker runtime/queue/relay and the financial service's outer completion boundary are the intended integration points. Proposed paths are design locations, not a claim that those modules exist today. Logs allowlist role/event/level/time, a safe UUID request ID, normalized route/method/status/duration, fixed error categories and required internal transaction/event correlation. Never spread request/error objects or log bodies, headers, cookies, JWTs, passwords, amounts, user/account identifiers, keys, reasons or environment strings.

**Financial correctness:** Mongo can retry a transaction callback. Incrementing success or logging an external effect inside that callback can duplicate observations before a final commit. Observe one outer acknowledged outcome after commit/replay resolution, and make observers unable to throw/change the financial result. `new_ack`, `replayed_ack`, expected rejection, conflict, retry and server error have distinct meanings. Such counters reset on process restart and can miss a crash/lost acknowledgement; the read-only reconciliation result remains the financial-health authority.

**Tracing decision:** The proposal defers an OpenTelemetry collector/storage backend initially: the single-node memory budget, privacy constraints and useful request/event correlation make another platform unjustified before the required drills work. Correlation logs are not distributed traces. A future path would propagate sanitized W3C context through request/outbox/job spans with no user baggage or raw Mongo parameters. No tracing success is claimed from evaluating it.

**Practice/interview:** Use only synthetic sentinel credentials to prove they never appear in captured logs. Cause a telemetry sink failure and require unchanged financial effects. Q: Does a shared request ID prove a trace? A: no; a trace additionally models span relationships/timing/context. **Resources:** [OpenTelemetry signals/traces](https://opentelemetry.io/docs/concepts/signals/traces/), [Prometheus instrumentation](https://prometheus.io/docs/practices/instrumentation/).

## 36. Prometheus metrics, PromQL and provisioned Grafana

**Learning status:** Proposed, with no fabricated dashboard values. **Prerequisites:** Topics24/35, rates, histograms, aggregation and Kubernetes discovery. The maintained official Node client was inspected as `@prometheus-io/client` (the old `prom-client` package is deprecated); reverify/pin/audit it during approved implementation rather than assuming a remembered version.

**Metric types and collection:** A counter accumulates events and resets when its process restarts; a gauge represents a current value; a histogram tracks counts in duration/value buckets plus sum/count. Use seconds/bytes and bounded labels. Never attach account/user/transaction/request IDs, emails, keys or raw URL paths to metrics. Unknown routes become one finite label. Histogram buckets can be aggregated across replicas before estimating p50/p95/p99; averaging per-process summary percentiles is not equivalent.

**Proposed pipeline:** Protected private metrics listeners on9464 require a runtime-only bearer secret. Prometheus pulls every15seconds with a5-second timeout; no frontend/public metrics proxy is added. Headless role-specific Services and pod-IP DNS discovery scrape each process instead of randomly mixing counters behind a load-balanced Service. Default process metrics describe Node, not whole-node usage. A narrowly authorized namespace-scoped kube-state-metrics exporter may supply actual pod readiness/restart/resource-state signals. Bounded relay collectors report queue/outbox state once; failed collection is unavailable/stale, not a zero-length queue. Read-only reconciliation runs independently of scrapes with bounded work and explicit freshness.

**PromQL examples (proposed names):** `sum(rate(bank_http_requests_total[5m]))` estimates request throughput. `histogram_quantile(0.95, sum by (le) (rate(bank_http_request_duration_seconds_bucket[5m])))` estimates aggregate p95 from the chosen buckets. A5xx numerator divided by all relevant requests measures server error rate; expected insufficient-funds409 is not a server fault. `up` means the scrape succeeded, not that financial reconciliation is healthy. Global queue/outbox gauges across duplicate observers require deliberate `max`/one-owner semantics, not an accidental sum.

**Grafana/reproducibility:** The proposed monitoring overlay provisions Prometheus data source and four dashboards: application, financial integrity, queue/workers and infrastructure. Grafana queries stored real samples; JSON dashboard definitions and source provisioning make a fresh environment reproducible. Anonymous access is disabled, administrator credentials are generated privately, and access is loopback port-forward only. Bounded PVC retention/resource settings keep the laptop practical. Verify data-source queries/panel values and capture actual synthetic screenshots, not empty panels or invented demo series.

**Practice/interview:** Generate controlled traffic, explain counter resets and compare a mean with p95. Q: Why not label a latency histogram with account ID? A: each value expands stored series and leaks identity. Q: Does `up=1` prove worker delivery? A: no; completion/lag/receipt evidence is separate. **Resources:** [official Node client](https://github.com/prometheus/client_js), [metric naming](https://prometheus.io/docs/practices/naming/), [PromQL](https://prometheus.io/docs/prometheus/latest/querying/basics/), [Grafana provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/).

## 37. SLI/SLOs, alerts, incident response and measured recovery

**Learning status:** Proposed reliability exercises, not an uptime/SLA or MTTR claim. **Prerequisites:** Topics35/36, expected business errors versus infrastructure failures, readiness and read-only reconciliation.

**Service objectives:** An SLI is a defined measured signal, such as successful eligible HTTP responses divided by eligible requests. An SLO sets a target and time window for that signal. An SLA is an external agreement with specified consequences; this educational app has no customer SLA. An error budget is the permitted bad-event fraction implied by the SLO: a hypothetical99.9% objective permits0.1% bad eligible events over its window. Define the denominator, exclusions, measurement point and freshness before interpreting the number; expected insufficient-funds or unauthorized rejections are not automatically infrastructure downtime. Do not infer a30-day objective from a short local drill.

**Proposed alerts:** Detect missing/unreachable required targets, database/Redis failure, sustained5xx with minimum traffic, excessive p95, unavailable/stalled workers, growing queue/outbox age, reconciliation discrepancies and stale/failed scans. Include an absent-target condition so removing all pods does not remove the alert signal. Prometheus evaluates expressions repeatedly; `for` distinguishes sustained conditions from an isolated sample. Document pending→firing→resolved and recovery conditions. Normal rule windows remain meaningful; a clearly separate synthetic-drill overlay may shorten them for controlled verification. `promtool test rules` checks timing with synthetic inputs, which are rule tests rather than fabricated dashboard measurements. No external paid notification service or delivered Alertmanager routing is claimed.

**Incident mechanism/project:** Proposed monitoring rules and incident/runbook documentation map each alert to observations and safe actions. Start with symptom/time/scope and preserve correlation logs, replica/dependency status and current financial health. Check recent compatible release/config changes, distinguish expected rejection from actual failure, mitigate only owned resources, then verify reconciliation and unique notification receipts after recovery. Never repair money, delete PVCs, flush Redis or restore records automatically to silence an alarm. Record a factual timeline and follow-up prevention work, not blame.

**Failure demonstrations/MTTR:** After approval, terminate an owned API/worker pod, interrupt only the synthetic Redis/Mongo workload, delay queue processing and apply bounded load. Observe real metrics/logs/alerts, automatic replacement/retained state and financial recovery. MTTR is the mean of measured repair/recovery intervals under a specified definition; report each actual incident interval and use a mean only when multiple comparable observations exist. Detector delay, mitigation time and time until verified healthy are distinct. A one-node experiment does not prove multi-node disaster recovery.

**Commands/practice/interview:** Proposed checks include `promtool check rules <rule-file>`, `promtool test rules <test-file>` and read-only Prometheus query/alerts APIs, executed through the documented owned environment with rtk prefixes. Q: Why can alerts flap? A: transient conditions, missing data and overly short windows can alternate state; evaluation/freshness/recovery policy must be deliberate. Q: Is restarting a process enough to close a banking incident? A: no; dependency, financial reconciliation and asynchronous receipt checks must establish recovery. **Resources:** [Prometheus alert rules](https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/), [rule unit tests](https://prometheus.io/docs/prometheus/latest/configuration/unit_testing_rules/), [SRE objectives](https://sre.google/sre-book/service-level-objectives/), [incident response](https://sre.google/sre-book/managing-incidents/).

## Deferred study and current proposal boundaries

### Runtime debugging follow-through: readiness and service discovery

Actual container testing exposed failures that static configuration did not: `mongosh --file` connects before executing a script unless `--nodb` is used; a spawned Redis process needs bounded readiness polling; a container's address can change after restart while its service name remains stable. Nginx now uses Docker's DNS resolver, a shared upstream zone and `resolve` so the private API name can be refreshed. The observed502 after restart was a stale upstream address, not ledger corruption. Readiness, reachability, job completion and financial reconciliation each prove different things. See the [dated runtime evidence](docs/verification/2026-12-06-milestones-1-10.md).

Interview exercise: explain why a healthy API could still be unreachable through a healthy proxy, and how a restart/persistence acceptance test detects that gap. For local Redis tests, explain why a bounded polling loop with owned process-exit detection is stronger than a fixed sleep. Never diagnose these problems by deleting database volumes.

- Legacy migration still requires inventory, verified backup/restore, unit conversion and separate approval; no automatic conversion is included.
- External email/SMS, recovery/MFA, production TLS/secret rotation/least-privilege roles, multi-node resilience and backup rehearsal require separately bounded work.
- CI/CD11 and the combined Kubernetes12/observability13 design/plan are explicitly approved; actual local/hosted/cluster/monitoring status belongs in dated acceptance reports. Cloud deployment14, AI/ML fraud intelligence15 and unnecessary microservices are outside this session. Additional infrastructure still needs evidence.
- Personal placement readiness requires reproducing the tests and explaining failure boundaries independently. Final project completion/publication belongs in HANDOVER and dated verification reports.

## Runtime case study: cold DNS, probes and telemetry isolation

**2026-12-06 implementation checkpoint:** Milestone12 is published as `e315a7cb07ca61f7327e4e61ab9d1d6f4c8dc22c`. The observability pipeline and four dashboards described in Topics35–37 are now implemented in the working tree; pinned monitoring images have been acquired and actual promtool config/rule/five-scenario checks pass. Prior proposed labels describe the original design, not runtime completion. Real scrapes, dashboard observations, alert transitions and failure recovery remain pending; follow [testing boundaries](docs/testing.md) and dated evidence rather than inferring success from configuration.

**Asynchronous observer isolation:** A `try/catch` around a callback catches an immediate throw, but cannot catch a promise that rejects later. A logger adapter must also attach a rejection handler to returned promises/thenables. The regression runs Node with `--unhandled-rejections=strict` in a subprocess: RED terminates after financial acknowledgement observation; GREEN preserves one acknowledgement and exits normally. The business result/error must remain unchanged. Interview exercise: explain why merely declaring a logger `async` changes failure propagation, and why swallowing an observer error is appropriate while swallowing a transaction error is not.

**Configuration versus runtime availability:** Invalid token/mode/port is a configuration error and should fail startup before accepting traffic. A private exporter port collision is a runtime observer failure: log its fixed sanitized event while the banking API continues. Otherwise optional monitoring becomes a new financial availability dependency. API metrics default to loopback for local safety; Kubernetes explicitly binds the private pod interface so Prometheus can reach it. Binding, Service discovery, bearer authorization and current dependency health each establish different facts.

**Synthetic rule tests versus real detection:** `promtool test rules` feeds authored input series into alert expressions to check absent targets, thresholds and sustained conditions deterministically. It proves expression behavior under those inputs, not that the application emits the intended samples or that Grafana can query them. Runtime acceptance separately verifies per-pod targets, measured values and pending→firing→resolved transitions. Prometheus `up=1` proves scrape reachability; readonly reconciliation and unique durable receipts establish financial recovery.

The [Kubernetes restart evidence](docs/verification/2026-12-06-kubernetes-resume.md) demonstrates a retained Mongo replica-set member entering REMOVED when its stable name could not resolve before startup. The fix waits for DNS to match the pod's Downward API IP before starting mongod, with finite attempts and a hard deadline; it never rewrites rs.conf or repairs records. MongoSH launch overhead also caused false liveness failures: TCP now tests process reachability, while a separate longer hello/setName readiness check still proves the correct primary. The same-node cold recovery took231,287ms in that observed run; the69-second guard interval includes shell startup and waiting, not pure DNS latency. These are measured local recovery observations, not an SLA.

Docker29 multi-platform indexes can reference unpulled foreign-platform blobs when kind imports all platforms. The executed workaround exports onlylinux/amd64 into a temporary archive, imports it and removes only that newly generated archive. It does not justify pruning old images/volumes. Leader-election lease timeouts during heavy I/O were distinct from OOM: inspect termination reasons, API/etcd latency, memory/I/O PSI and actual host headroom instead of guessing from a restart count.

Financial telemetry is an observer after the final driver outcome, never inside a retryable transaction callback. New tests cover retry, rollback, lost acknowledgement and throwing sinks: acknowledged-outcome counters are operational evidence, not durable ledger totals. Counters reset and processes can crash; read-only reconciliation remains the financial authority. Interview exercise: explain why one retried callback must not increment new-ack twice and why stale/failed reconciliation must display unknown rather than healthy.
