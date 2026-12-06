# Backend API contract — version 2 fictional finances

## Observability integration checkpoint — 2026-12-06

API telemetry middleware generates or preserves a validated UUIDv4 `X-Request-Id` and echoes it on responses. Malformed caller correlation is replaced; it never becomes a metric label. Completion logs use only normalized route templates, method/status/duration and allowlisted correlation. The public application does not serve `/metrics` and the frontend does not proxy it.

Metrics are disabled by default. Explicit `METRICS_ENABLED=true` requires a private token of at least32 bytes; `METRICS_PORT` defaults to9464 and API `METRICS_HOST` defaults to loopback. Kubernetes explicitly opts into `0.0.0.0` on the pod's private network. The separate listener accepts only authenticated `GET /metrics`; missing/wrong bearer or a query token cannot authorize it. Invalid configuration fails startup, while a runtime exporter bind failure emits a sanitized fixed event and preserves the banking listener. [Observability](observability.md) distinguishes implemented behavior from pending cluster acceptance.

Base path `/api`. JSON requests are capped at 16 KiB. Use `Authorization: Bearer <token>` or the HttpOnly session cookie. Explicit authorization takes precedence; invalid explicit headers never fall back to a cookie. Production cookies require HTTPS. State-changing cookie requests enforce same-origin checks; configure `APP_ORIGIN` exactly.

## Authentication and accounts

| Method/path | Input | Success | Boundary |
| --- | --- | --- | --- |
| POST `/auth/register` | `email`, `name`, `password` | 201: sanitized `user`, `token`, cookie | No public role assignment; password ≥12 characters and ≤72 UTF-8 bytes |
| POST `/auth/login` | `email`, `password` | 200: sanitized `user`, `token`, cookie | Generic invalid-credential response |
| POST `/auth/logout` | No body required | 200; clears cookie and revokes valid token | Repeatable even if no/invalid token |
| POST `/accounts` | No financial input | 201: `account` | Authenticated owner; zero-balance ordinary INR account |
| GET `/accounts` | None | 200: owned `accounts` | Current owner only |
| GET `/accounts/balance/:accountId` | ObjectId path | 200: `accountId`, `balancePaise`, `currency` | Other owner's account returns 404; malformed ID 400; incompatible data 409 |
| GET `/reconciliation` | None | 200: complete diagnostic report | System role only; details in [reconciliation](reconciliation.md) |

Duplicate registration returns 422. Missing, expired, malformed, revoked and deleted-user sessions return 401. System-only routes return 403 for an ordinary user. Registration ignores requested `systemUser`; account creation ignores requested owner, kind and balance.

## Transfer and fictional issuance

`POST /transactions` requires an authenticated owner of the ordinary sender account:

```json
{
  "fromAccount": "111111111111111111111111",
  "toAccount": "222222222222222222222222",
  "amountPaise": 10000,
  "idempotencyKey": "fictional-transfer-001"
}
```

`POST /transactions/system/initial-funds` requires a persisted system user who owns the configured `SYSTEM_ACCOUNT_ID` account of kind `system`:

```json
{
  "toAccount": "111111111111111111111111",
  "amountPaise": 100000,
  "idempotencyKey": "fictional-issuance-001"
}
```

The trusted operator may issue fictional funds to any active ordinary account, including another simulated customer's account. Only the designated system source may go negative for issuance. Ordinary transfer routes cannot debit system accounts or credit system accounts.

Both return `{ "transaction": { ... }, "replayed": false }` with 201 on first commit; an identical completed retry returns 200, `replayed: true`, and the same transaction ID. Records include actor, operation, from/to accounts, `amountPaise`, INR currency, completed status, key, fingerprint and creation time. No uncommitted pending state is externally visible.

Amounts must be JSON numbers representing positive safe integer paise, at most `1000000000000` per operation. ₹100 = `10000` paise. Legacy `amount`, strings, fractions, zero, negatives and unknown fields return 400 `INVALID_REQUEST`; **there is no silent rupee conversion**. Accounts must be distinct, active, version 2 and INR-compatible. Keys match `[A-Za-z0-9._:-]{1,128}` and are scoped to actor and operation. Reuse with a different canonical request returns 409 `IDEMPOTENCY_CONFLICT`. Keep the same key when retrying an uncertain result.

| Code | HTTP | Meaning/action |
| --- | --- | --- |
| `INVALID_REQUEST` | 400 | Fix request; no financial writes |
| `ACCOUNT_NOT_FOUND` | 404 | Missing/inaccessible source or destination |
| `ACCOUNT_UNAVAILABLE` | 409 | Frozen or closed account |
| `FORBIDDEN` / `FORBIDDEN_ACCOUNT_KIND` | 403 | Role or account-kind boundary |
| `INSUFFICIENT_FUNDS` | 409 | Conditional debit declined; no financial effect |
| `BALANCE_LIMIT` | 409 | Credit/issuance would exceed safe integer bounds |
| `IDEMPOTENCY_CONFLICT` | 409 | Same scoped key, different payload |
| `INCOMPATIBLE_DATA` | 409 | Legacy records/index or incompatible account; migration review required |
| `SYSTEM_ACCOUNT_NOT_CONFIGURED` | 503 | Trusted issuer source not configured |
| `FINANCIAL_INDEXES_NOT_READY` | 503 | Required unique indexes unavailable; do not bypass |
| `RETRY_SAME_KEY` | 503 | Retry identical payload and key; do not create a new key |

Unexpected errors return a sanitized 500. A lost HTTP response can occur after commit: reuse the original key. Email is excluded from transaction retry callbacks and request success; the approved background path provides asynchronous in-app receipts through a Mongo outbox and Redis/BullMQ, with actual integration/runtime status in [workers](workers.md). A receipt delay is not a failed payment. There is no debit-only cash withdrawal endpoint; the concurrency demonstration withdraws from one ordinary account by transferring to another fictional account.

## Owned history, statements and administrative audit

History/statements are implemented in the approved continuation; see [history contract](history.md) for parameters, cursor examples, caps and query-plan evidence.

| Method/path | Access | Result |
| --- | --- | --- |
| GET `/accounts/:accountId/transactions` | Account owner | `{transactions,nextCursor}`; signed caller/account/filter-bound pagination |
| GET `/transactions/:transactionId` | Either participating owner | Safe transaction and validated paired ledger references |
| GET `/accounts/:accountId/transactions/summary` | Owner | Exact integer-string opening/credits/debits/closing |
| GET `/accounts/:accountId/transactions/statement` | Owner | Snapshot JSON or CSV (`format=csv`) |
| GET `/admin/transactions` | Persisted system role | Bounded safe monitoring |
| GET `/admin/audit-events` | Persisted system role | Bounded append-only event timeline; private reasons admin-only |

Filters: `direction`, `operation`, immutable `status=COMPLETED`, `start` inclusive / `end` exclusive UTC ISO timestamps, exact `transactionId`, `limit` (1–100, default25) and `cursor`. Reversal information is derived once that feature is integrated; originals remain COMPLETED. Unknown/query-object fields and malformed bounds return400. Foreign resources return404. Cursor corruption/context reuse returns400 `INVALID_CURSOR`; statement cap returns503 `HISTORY_LIMIT_EXCEEDED`; broken/legacy evidence returns409 `INCOMPATIBLE_DATA`. Protected history responses use `Cache-Control: no-store`. No cursor promises a persistent cross-request snapshot.

## Account lifecycle

See [lifecycle rules and examples](lifecycle.md). Existing create/list/balance routes remain supported; creation now commits a zero ordinary account and its audit event atomically.

| Method/path | Access/input |
| --- | --- |
| GET `/accounts/:accountId` | Owned safe details including revision |
| PATCH `/accounts/:accountId/settings` | Owner: nickname, expectedRevision, idempotencyKey |
| POST `/accounts/:accountId/close` | Owner: expectedRevision, idempotencyKey; active/zero balance |
| GET `/admin/accounts/:accountId` | Persisted system role |
| POST `/admin/accounts/:accountId/state` | System: status, reason (3–500 trimmed characters), expectedRevision, idempotencyKey |

Commands return200 with `{account:{accountId,status,revision,nickname?},eventId,replayed}`. Account state is ACTIVE/FROZEN/CLOSED. Only a system operator freezes/unfreezes; CLOSED is terminal. No SUSPENDED state is implemented because it adds no distinct rule. Settings allow a 1–80-character nickname with no controls; no financial/role/owner overrides. A truly absent revision on older version-2 data is initial0; malformed revisions fail closed.

Identical committed commands replay before current state/revision checks, even after later valid changes. Reusing the same actor/operation/key with changed account/payload returns409 `IDEMPOTENCY_CONFLICT`; stale revisions409 `STALE_REVISION`; invalid transitions409 `INVALID_TRANSITION`; nonzero closure409 `NONZERO_BALANCE`; revision exhaustion409 `REVISION_LIMIT`; system-account commands403 `PROTECTED_SYSTEM_ACCOUNT`. Invalid inputs400 and inaccessible ordinary accounts404. Audit command and conditional account update commit together; lifecycle/transfer writes serialize through the shared account document.

## Full compensating reversals

System-only `POST /transactions/:transactionId/reversals` accepts `{idempotencyKey,reason}` only. It derives inverse accounts/amount from an eligible ordinary completed transfer; both accounts must be active/ordinary, with enough original-recipient funds. New201/replay200 returns `{transaction,replayed}`. Original status/history remain immutable; history exposes reversalOf, derived reversalStatus and reversalTransactionId; private reason is audit-only.

Unsupported originals409 REVERSAL_NOT_ELIGIBLE; another key for an already reversed original409 ALREADY_REVERSED; corrupt original evidence409 INCOMPATIBLE_DATA; insufficient funds/status/bounds use existing409 codes. No partial refunds/system-issuance reversals. See [policy/recovery](reversals.md).

## Browser integration

`GET /auth/me` requires the current persisted session and returns sanitized `{user:{_id,name,email,systemUser}}`, never password/token/secret. Deleted/revoked/expired credentials return401. All API responses now carry Cache-Control:no-store. Owned account lists use explicit validated projections and reject incompatible legacy financial data with409 rather than sending ambiguous balances to the dashboard.

System-only `GET /admin/accounts` accepts limit1–100(default25), optional ACTIVE/FROZEN/CLOSED status, and a validated last-ObjectId cursor; it returns `{accounts,nextCursor}` in descending ID order. This transparent cursor is a seek position, not an access token; persisted system authorization applies on every request. Account fields are explicitly projected and malformed finance/revision state fails closed. See [frontend](frontend.md) for same-origin cookie/proxy configuration and actual browser workflows.

## Authentication admission and background receipt contracts

These background routes are mounted in the actual application and both actual-app route tests passed. Startup initializes the outbox/notification models and configured authentication limiter before listening; graceful shutdown drains HTTP before closing Redis and MongoDB. Six real Redis acceptance tests passed, covering admission counters and queue/worker recovery; current evidence and any subsequent review limits are recorded in [workers](workers.md).

| Method/path | Access/input | Result |
| --- | --- | --- |
| GET `/notifications` | Current user; optional `limit` 1–100 (default 25), last-ObjectId `cursor` | `{notifications,nextCursor}` with recipient-owned receipt references and read state, descending ID order |
| POST `/notifications/:notificationId/read` | Current recipient; no body fields | `{notificationId,read:true}`; repeated marking is safe |
| GET `/admin/jobs` | Persisted system role; optional bounded `limit`, ObjectId `cursor`, `status` | `{jobs,nextCursor}` with sanitized Mongo outbox delivery state/attempts/error codes |

Job `status` is `pending`, `dispatched`, `completed` or `failed`. Unknown/query-object fields, invalid cursors/limits/status and nonempty mark-read bodies return 400 `INVALID_REQUEST`. Foreign/missing notifications return 404 `NOTIFICATION_NOT_FOUND`; ordinary job-monitor callers return 403. Notification status filters are unsupported. These routes expose neither raw queue commands nor financial mutation; receipt rows reference an existing transaction and operation. Private reasons, payload fingerprints, bearer credentials and Redis connection details are not notification/job fields. Lists use no-store. A seek cursor is pagination state, never authorization or a cross-page snapshot.

With `AUTH_RATE_LIMIT_MODE=redis`, registration/login admission uses atomic IP and normalized-identity counters. Defaults are 10 attempts in 60 seconds, configurable by validated server environment. Exceeding either returns 429 `{code:"AUTH_RATE_LIMITED",message:...}` plus `Retry-After` seconds. Store failure returns 503 `AUTH_RATE_LIMIT_UNAVAILABLE` instead of disabling configured admission protection. This does not change financial request keys or bypass current persisted user checks; see [security](security.md).
