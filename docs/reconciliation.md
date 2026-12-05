# Reconciliation API

`GET /api/reconciliation` requires a current authenticated system user. Missing or invalid sessions return 401; ordinary users receive 403. The response uses `Cache-Control: no-store` because financial diagnostics must not be cached.

A completed scan returns 200 with `complete: true`, `healthy`, `checkedAt`, record counts, `totals`, and `issues`. A report can complete successfully and report an unhealthy journal. Totals and diagnostic balance values are decimal integer strings in paise, because journal sums can exceed JavaScript's safe integer range even when individual transfers are bounded. An empty dataset is healthy.

Example shape:

```json
{
  "complete": true,
  "healthy": false,
  "checkedAt": "2026-12-05T10:00:00.000Z",
  "counts": { "accounts": 3, "transactions": 2, "ledgerEntries": 3 },
  "totals": { "debitPaise": "125000", "creditPaise": "100000" },
  "issues": [
    { "code": "LEDGER_PAIR_MISMATCH", "transactionId": "fictional-record-id", "entryCount": 1 }
  ]
}
```

The example illustrates the response shape, not a complete report for that dataset. Findings use these codes:

| Code | Meaning |
| --- | --- |
| `LEGACY_RECORD` | A financial record lacks the exact version-2 format marker. |
| `INVALID_ACCOUNT` | A balance is not a safe integer, currency is not INR, or account kind is unsupported. |
| `NEGATIVE_BALANCE` | An ordinary account has a negative stored balance. |
| `MISSING_ACCOUNT` | A journal or transaction reference has no matching account. |
| `INVALID_TRANSACTION` | Amount ceiling, currency, actor ownership, completion state, operation, account kinds, or distinct-account requirements are invalid. |
| `INVALID_LEDGER_ENTRY` | Version, positive safe integer amount, currency or entry type is invalid. |
| `ORPHAN_LEDGER_ENTRY` | A journal entry references a nonexistent transaction. |
| `LEDGER_PAIR_MISMATCH` | A transaction does not have exactly one matching sender debit and recipient credit. |
| `ACCOUNT_BALANCE_MISMATCH` | Stored account balance differs from signed journal history. |
| `GLOBAL_LEDGER_IMBALANCE` | Valid debit and credit journal totals differ. |
| `INVALID_REVERSAL` | Missing/ineligible original, wrong inverse amount/accounts or multiple compensation. |
| `INVALID_REVERSAL_AUTHORIZATION` | Missing/mismatched linked immutable system audit evidence. |

The endpoint uses one MongoDB snapshot with sequential reads, query time limits and a cap of 10,000 records per collection. It returns 503 with `RECONCILIATION_LIMIT_EXCEEDED` if that cap is exceeded. There is no client-controlled limit parameter and no partial healthy result. Tests can inject a lower internal limit to verify this boundary. A larger deployment needs a separately designed incremental or background reconciliation flow.

No records are corrected, migrated or deleted. Investigate discrepancies and preserve evidence; a future repair process requires separate review. Internally consistent coordinated tampering can evade reconciliation. Restrict database privileges and protect backups independently.

Reversal authorization is read inside the same snapshot as financial records through bounded ObjectId-indexed lookup; internal evidence-cap overflow returns503 RECONCILIATION_LIMIT_EXCEEDED. Ordinary ownership validation is unchanged; the exception requires exact lineage and commit-time system evidence. Deleted/role-changed operators do not invalidate history. Added tests corrupt lineage/audit fields, interleave audit mutation and exercise the cap.

Implementation: `Backend/src/services/reconciliation.service.js`; API boundary: `Backend/src/routes/reconciliation.routes.js`; reproducible tests: `Backend/test/reconciliation.test.js`.
