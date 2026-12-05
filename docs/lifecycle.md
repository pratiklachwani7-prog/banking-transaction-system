# Account lifecycle and supported settings

The lifecycle manages ordinary fictional INR accounts. It does not mutate financial history or introduce suspended accounts, reservations, cash handling or automatic repair. `ACTIVE`, `FROZEN` and `CLOSED` are the supported states; `SUSPENDED` is omitted because this bounded milestone has no distinct rule requiring it.

## State machine and permissions

| Action | Who may perform it | Rules |
| --- | --- | --- |
| Create ordinary account | Authenticated existing user | Server fixes owner, INR, kind, zero balance and revision 0; account/audit commit together |
| ACTIVE → FROZEN | Persisted system user | Bounded reason, matching expected revision and idempotency key |
| FROZEN → ACTIVE | Persisted system user | Bounded reason, matching expected revision and idempotency key |
| ACTIVE → CLOSED | Owner or persisted system user | Exactly zero balance; matching expected revision and key |
| CLOSED → any state | Nobody in this scope | Closure is terminal; financial history remains available |
| Change nickname | Owner | Active/frozen ordinary account; 1–80 trimmed characters, no control characters |

The designated issuance account and all accounts of kind `system` reject lifecycle/settings commands. An owner cannot unfreeze an administrative restriction. A frozen account must be explicitly unfrozen before closure. Current transaction records commit atomically as completed: there is no persisted pending-payment reservation to clear before closure. Concurrency is enforced by transactional writes to the same account documents.

```mermaid
stateDiagram-v2
  [*] --> ACTIVE: create ordinary account
  ACTIVE --> FROZEN: system + reason
  FROZEN --> ACTIVE: system + reason
  ACTIVE --> CLOSED: owner/system + zero balance
  CLOSED --> [*]
```

## API

All paths are under `/api`. Existing bearer/cookie authentication applies. Financial responses use `Cache-Control: no-store`.

| Endpoint | Required input | Response |
| --- | --- | --- |
| GET `/accounts/:accountId` | Owned account ID | `{account}` with financial fields, nickname and effective lifecycle revision |
| PATCH `/accounts/:accountId/settings` | `nickname`, `expectedRevision`, `idempotencyKey` | Immutable action identity/result; first response `replayed:false`, identical retry `true` |
| POST `/accounts/:accountId/close` | `expectedRevision`, `idempotencyKey` | Same action response shape |
| GET `/admin/accounts/:accountId` | Persisted system role | Administrative account detail |
| POST `/admin/accounts/:accountId/state` | `status`, `reason`, `expectedRevision`, `idempotencyKey` | Controlled system state action |

Example ordinary settings body:

```json
{"nickname":"Fictional expenses","expectedRevision":0,"idempotencyKey":"nickname-001"}
```

Example system state body:

```json
{"status":"FROZEN","reason":"Fictional review requested","expectedRevision":1,"idempotencyKey":"freeze-001"}
```

Action responses contain `account` (accountId/status/revision/optional nickname), `eventId` and `replayed`. An idempotent replay returns the original action snapshot even if a later valid action changed the account again; fetch details for its current state. Unknown fields are rejected; these endpoints never accept owner, kind, currency, balances or arbitrary account updates. Reasons are trimmed 3–500-character private administrative text, not customer-visible financial history metadata. Do not include real personal information.

Invalid IDs/inputs return 400. Inaccessible ordinary resources return non-disclosing 404; absent/deleted identity returns 401; system-role and protected-account violations return 403. Stale revision, invalid/terminal transition, nonzero closure, incompatible data, revision exhaustion and mismatched key payload return distinct 409 codes. A bounded unresolved retry returns 503 `RETRY_SAME_KEY`; retry the original key/payload.

## Revision, idempotency and atomic audit

Version-2 accounts created before this capability may lack the optional `revision` field. Only a truly absent field means initial revision 0; null/negative/noninteger values fail closed. Reads do not rewrite records. A revision-zero conditional matches absent or numeric zero; the same update writes the next revision plus status/nickname. Revision exhaustion is rejected before exceeding JavaScript's safe integer range.

Each command uses an audit `eventKey` derived from canonical `[actorId, operation, idempotencyKey]`; account/payload are **not** part of uniqueness. A separate fingerprint includes account, target action, expected revision and normalized fields. Changed account/payload under the same scoped key conflicts. Authentication/ownership/system authorization is checked before replay, but committed-key lookup precedes current state/revision tests so safe retries do not become stale-state failures.

The unique immutable audit event stores a sanitized before snapshot, action result, current actor-role snapshot and private reason. Command/audit claim and conditional account update share a MongoDB snapshot transaction with majority write concern. Failures abort all effects; unknown commit outcomes recover through the same unique key. No external calls occur inside callbacks. Sessions always end. Public account creation also commits its zero account and creation audit together; its existing API does not promise request-key idempotency.

## Concurrent transfers

Lifecycle and financial services write the same account records. A transfer still requires active source and recipient inside its transaction. Concurrent freeze/closure conflicts with the financial write; the driver retries the operation against the committed state. A valid serial outcome is either payment before restriction or rejection after restriction. Ordinary balances never become negative through these paths, and closing a zero account cannot let a later transfer credit the closed recipient.

The application hooks protect immutable audit/financial models, but privileged raw database writers can bypass them. Restrict database credentials and preserve independent backups. No current command is an administrative override of financial invariants, an automatic migration, or a workflow for reopening/repairing closed accounts.

Implementation: [lifecycle service](../Backend/src/services/account-lifecycle.service.js), [account controller](../Backend/src/controllers/account.controller.js), [owned routes](../Backend/src/routes/account.routes.js), [administrative routes](../Backend/src/routes/account-admin.routes.js). Acceptance tests: [accounts.lifecycle.test.js](../Backend/test/accounts.lifecycle.test.js). Tests use only the owned disposable MongoDB replica set, including controlled races, audit rollback and simulated lost acknowledgement after a real commit. See the session verification report for final executed counts and publication status.
