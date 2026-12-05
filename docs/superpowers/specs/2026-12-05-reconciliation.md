# Read-only financial reconciliation

**Date:** 2026-12-05. **Authorization:** The user's continuous-development request authorizes a bounded third feature and routine decisions within the approved paired-ledger architecture. This specification uses that authorization; no migration, repair, paid infrastructure or new architecture is introduced.

## Scope and dependencies

After the authentication and atomic-ledger foundation, expose `GET /api/reconciliation` to authenticated system users only. Read accounts, transactions and ledger entries within one MongoDB snapshot transaction. Return a structured report showing whether stored balances agree with the journal and whether each committed transaction has exactly the correct debit and credit. Ordinary users must receive 403 and unauthenticated callers 401.

This is an independently demonstrable diagnostic capability: an operator can distinguish a healthy journal from missing pairs, mismatched amounts/accounts, orphan records, incompatible legacy records and incorrect balances. Reports never repair, update or delete financial records. Existing live data is not inspected as part of development.

## Design and alternatives

Reuse the existing MongoDB session architecture and raw collection reads so Mongoose defaults cannot conceal missing legacy format markers. Read all three collections sequentially in a snapshot, then validate references, pair shapes, positive safe integer amounts, INR currency, account kinds and nonnegative ordinary balances. Sum integer journal values with BigInt and serialize diagnostic totals as decimal strings to avoid aggregate overflow. Compare account balances with signed ledger totals.

A bounded full scan is appropriate for this educational dataset. A fixed default cap of 10,000 records per collection and query time limits prevent an unbounded request. If any collection exceeds the cap, fail explicitly with 503 and `RECONCILIATION_LIMIT_EXCEEDED`; never describe a partial scan as healthy. Incremental reconciliation, persisted reports, background jobs, cryptographic tamper evidence, real-time monitoring and automatic repair are deferred.

The report includes `complete`, `healthy`, collection counts, integer-string totals, and issues with stable codes and relevant record IDs. It contains no credentials, password hashes, JWTs or personal user information. A completed scan returns 200 even when issues exist, since detecting discrepancies is a successful diagnostic operation. Infrastructure failures return sanitized errors.

## Acceptance criteria

- Healthy fictional funding and transfer journals reconcile exactly; empty collections produce a complete healthy report.
- Each missing/extra/malformed ledger pair, orphan reference, legacy record and balance mismatch is detected without writes.
- Negative ordinary balances, invalid monetary values and incompatible currency are reported.
- Every report uses a consistent database snapshot; sessions are ended on success and failure.
- The scan cap fails explicitly and system-only authorization is verified at the API boundary.
- Isolated replica-set integration fixtures prove detection by deliberately corrupting raw test collections, never development data.

## Limitations

Reconciliation detects internal consistency, not every possible malicious coordinated rewrite. Database credentials remain a trust boundary. A single-node test replica set does not establish production availability. The endpoint is intended for bounded educational workloads and does not change the existing financial write contract.
