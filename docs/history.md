# Owned history, statements and administrative audit

All endpoints require a current session. Customers can query only owned accounts and can view one transaction if they own either participating account. Foreign resources return a non-disclosing 404. Administrative monitoring/audit uses the persisted system role and separate routes. Responses use `Cache-Control: no-store`.

## Customer API

| Method/path | Result |
| --- | --- |
| GET `/api/accounts/:accountId/transactions` | `{transactions,nextCursor}` |
| GET `/api/transactions/:transactionId` | `{transaction,ledgerEntries}` with validated matching debit/credit references |
| GET `/api/accounts/:accountId/transactions/summary` | Exact integer-string opening, credit, debit and closing amounts |
| GET `/api/accounts/:accountId/transactions/statement` | Snapshot JSON including journal movements, or downloadable CSV with `format=csv` |

History query parameters: `direction=incoming|outgoing`, `operation=transfer|funding|reversal`, `status=COMPLETED`, `transactionId=<exact ObjectId>`, UTC ISO `start` inclusive and `end` exclusive, `reversalStatus=REVERSED|NOT_REVERSED`, `limit` (default 25, maximum 100), and `cursor`. Dates must include time and `Z`, for example `2026-12-05T00:00:00.000Z`. Invalid dates, inverted ranges, repeated parameters, query objects, unknown names and invalid identifiers return 400.

The immutable stored transaction status remains COMPLETED. Reversal state is derived separately from a linked compensating transaction; originals are not changed. Customer projections omit actors, keys, fingerprints, password/role records and private administrative reasons. Detail validates transaction metadata, referenced accounts and exactly one equal sender debit/recipient credit inside a snapshot; incompatible financial evidence returns 409.

## Pagination decision

Rows sort descending by `(createdAt,_id)`. A timestamp plus unique-ID keyset avoids offset drift and a growing deep-page skip. The opaque cursor contains a version, page boundary, upper timestamp watermark and normalized actor/account/filter binding, authenticated by a purpose-separated HMAC. Tampering or reusing it with a different account/filter/page size returns 400 `INVALID_CURSOR`. Ownership is rechecked on every page; cursors never grant permission.

Rows newer than the watermark are excluded from continued traversal; strict timestamp/ID boundary conditions avoid repeat rows, including tied timestamps. Separate page requests do not constitute one persistent database snapshot. A transaction started earlier and committed later can become visible to a later read. Offset pagination is simpler for numbered pages but becomes progressively more expensive and is vulnerable to changes before an offset; it was not selected.

Direction-specific compound indexes `(fromAccount,createdAt desc,_id desc)` and `(toAccount,createdAt desc,_id desc)` support history, with a chronological transaction index for monitoring. The isolated fixed fixture's explicitly hinted outgoing query was verified using `explain('executionStats')`: IXSCAN, no blocking SORT, one result/key/document examined. This demonstrates the index/query shape on that fixture, not measured production throughput or a promise that the optimizer chooses the same plan at every scale.

## Summaries and statements

Summary/statement accept UTC `start` and `end`; statement additionally accepts `format=json|csv`. Direction/operation/status/ID/cursor/limit filters are intentionally rejected for statements so historical balance arithmetic cannot silently omit movements.

Opening balance sums journal entries before start; interval credits/debits determine closing balance. With no start, opening is zero. Values are added directly with BigInt and serialized as decimal integer strings. No floating-point aggregate is rounded before conversion. JSON includes the interval's safe journal references/amounts/timestamps; CSV includes totals and escaped controlled fields, guards spreadsheet formula prefixes and supplies an attachment filename containing only the validated account ID.

One MongoDB snapshot reads the owned account, historical journal, referenced transactions/accounts and matching pairs. The default maximum is 10,000 relevant account journal entries covering opening history plus movements through end. Above this bound, return 503 `HISTORY_LIMIT_EXCEEDED`; never certify a partial result. Undated/legacy financial evidence is rejected rather than silently filtered out. Missing transactions/accounts, unsafe/over-limit monetary values or broken pairs return 409 `INCOMPATIBLE_DATA`. Sessions end on success and errors. These are bounded account-history statements, not an assertion that the whole database passed reconciliation.

## System API and audit

`GET /api/admin/transactions` provides bounded safe monitoring with history filters except account direction. `GET /api/admin/audit-events` accepts `limit`, `cursor`, exact `subjectId`, and an uppercase allowlisted-shape `eventType`. It returns `{events,nextCursor}`. Audit projections exclude internal event keys and payload fingerprints; private reasons/results are available only to the authenticated system operator. Ordinary users receive 403. Both use deterministic signed-cursor pagination and query time limits.

Audit events start prospectively. They are not fabricated for earlier transfers or system bootstrap. Transactional audit immutability and financial write atomicity are covered by the audit service tests; raw privileged database administrators remain a separate trust boundary.

## Reproducible verification

Run `rtk proxy node --test test/history.test.js` from `Backend`. Tests use the owned temporary replica-set helper, fictional accounts and actual production funding/transfers. They exercise owner/outsider/anonymous access, safe projections and pair references, direction/type/status/date/exact-ID filters, invalid inputs, tied timestamps, inserts between pages, cursor tampering/context reuse, empty histories, exact historical statements/CSV, cap and legacy failure, broken-pair rejection, session cleanup, index execution statistics and the actual app route wiring. A pure arithmetic boundary test additionally verifies exact gross sums above JavaScript's safe-integer range; it is not a claim that the capped public statement returned a valid oversized account balance.

Source: `Backend/src/services/history.service.js`, `controllers/history.controller.js`, `routes/history.routes.js`, `routes/admin.routes.js`. Tests: `Backend/test/history.test.js`. Root project verification records the final aggregate suite after lifecycle/reversal integration.
