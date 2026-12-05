# Banking integrity learning guide

## Extended-session learning status — Milestones 4–11

**Latest scope:** The user explicitly approved Features 4–6 (history/audit, lifecycle and compensating reversals) and the [combined implementation plan](docs/superpowers/plans/2026-12-05-history-lifecycle-reversals.md). Implementation is underway; acceptance/publication status belongs in the verification report. Frontend/performance/Redis/container/CI topics remain future study. No concept is marked personally mastered merely because a plan or implementation exists.

The [eight-milestone design](docs/superpowers/specs/2026-12-05-banking-milestones-4-11.md) introduces the topics below; only its Features 4–6 scope is approved for this session. Reading or AI implementation never establishes personal mastery. Use these learning states independently: introduced; implemented in project (only after verified code exists); requires further study; requires practical revision; interview-ready only after personal verification.

| Topic group | Current project/learning status | Initial mechanism to study |
| --- | --- | --- |
| Keyset pagination, compound indexes, historical statements | Approved implementation underway; requires further study | Sort by timestamp + unique ID; bind cursor to filters; compute opening/movement/closing values exactly |
| Append-only administrative audit | Approved implementation underway; requires further study | Commit an immutable audit event in the same database transaction as the business change |
| State machines and optimistic versions | Approved implementation underway; requires further study | Allowlisted transitions + expected revision prevent stale state changes |
| Compensation versus database rollback/refund | Approved implementation underway; requires further study | A new inverse payment preserves the committed original; pre-commit rollback creates no payment |
| React/TypeScript, accessible forms, E2E | Introduced in design; requires practical study | A typed same-origin client consumes real APIs; backend permissions remain authoritative |
| Throughput, latency percentiles, profiling/query plans | Introduced in design; measurements pending | Measure the same isolated workload before/after an evidence-driven change |
| Redis, BullMQ, outbox, leases, idempotent consumers | Introduced in design; runtime/implementation pending | Durable Mongo event intent bridges publication gaps; delivery can repeat, financial effects cannot |
| Images, containers, replica-set-aware Compose | Introduced in design; Docker unavailable locally | Build/runtime separation, health, volumes and networking need actual container verification |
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

## Deferred study and next stages

- Legacy migration needs inventory, verified backup/restore, unit conversion and separate approval; no automatic conversion is included.
- Durable external notifications need an outbox or equivalent recovery and delivery-idempotency design.
- Deployment abuse controls, multi-node resilience, performance and operational monitoring need their own acceptance criteria.
- Frontend integration should build on the current backend contract after the approved history/lifecycle/reversal session is verified. Final status belongs in HANDOVER and the dated report.
- Redis, microservices, containers, Kubernetes and fraud models remain deferred until a concrete problem and trustworthy data justify them.
