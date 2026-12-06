# Full compensating transfer reversals

`POST /api/transactions/:transactionId/reversals` requires the persisted system role. Body fields are exactly `idempotencyKey` and `reason` (trimmed3–500 characters, no controls). IDs/accounts/amounts cannot be overridden through the body. New success201, identical committed retry200, both return `{transaction,replayed}`.

Only completed version-2 ordinary INR transfers are eligible. Issuance, partial refunds, reversal-of-reversal and closed-account recovery are excluded. Original transaction/journal remain byte-for-byte unchanged and status stays COMPLETED. A new immutable `operation: reversal` record links `reversalOf` to the original and `authorizationAudit` to the system-authorizing event. Customer history exposes lineage and derived `reversalStatus`, not private reasons/keys/fingerprints.

## Financial policy

Source is the original recipient, destination the original sender, amount/currency come from the original. Both must still be active ordinary accounts. Source must have the full amount; insufficient funds returns409 with no negative balance/reservation/partial compensation. Frozen/closed accounts reject. Original actor ownership and exactly matching original debit/credit evidence are validated before a new claim; corrupt basis returns409 INCOMPATIBLE_DATA.

The same financial transaction service handles claim, conditional debit, bounded credit, two compensating entries and authorizing audit in one session. No provider/queue call occurs inside it. The configured issuer cannot be used for this operation.

## Idempotency, uniqueness and recovery

Existing `(actor,operation,idempotencyKey)` uniqueness and canonical fingerprint protect requests. Fingerprint includes original identity, normalized private reason and derived financial values. Identical committed keys replay before already-reversed/current-state checks; changed payload returns409 IDEMPOTENCY_CONFLICT.

Unique `{reversalOf:1}` is partial on `{formatVersion:2,operation:'reversal'}`, excluding ordinary records without the field. Different keys for an already reversed original return409 ALREADY_REVERSED. Concurrent attempts commit one compensation. Unknown acknowledgement resolves by the same key/original, never an unkeyed debit; sessions end. Uncommitted failed keys can retry once funds/status permit.

Pre-commit failure/rollback has no payment effect. Reversal is a new payment after a successful commit. Refunds differ; a distributed saga is unnecessary for this one-database scope.

## Reconciliation and verification

Ordinary source-owner checks remain. Reversals require an eligible original, exact inverse/equal INR amount, one compensation and matching immutable system audit (actor, role snapshot, transaction/subject/event identity). Historical operator deletion does not invalidate past authorization. Evidence is fetched with financial records in one bounded snapshot; cap overflow fails explicitly. Missing/corrupt lineage or authorization yields INVALID_REVERSAL / INVALID_REVERSAL_AUTHORIZATION.

Tests use actual isolated Mongo sessions: success/roles/input, replay/conflict/concurrent keys, insufficient funds/inactive/overflow, all six checkpoints, real commit then injected lost acknowledgement, original byte preservation, corrupt original basis, HTTP/history privacy, historical authorization, snapshot interleaving and caps. This is not real network-partition/election verification or cryptographic resistance to database administrators.

From Backend: `rtk proxy node --test test/reversals.test.js test/reversal-reconciliation.test.js`; full regression `rtk npm test`. No existing database is used.
