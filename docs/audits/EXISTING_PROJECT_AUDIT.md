# Existing Project Audit

**Date:** 2026-12-04
**Status:** Completed discovery audit; no production changes made.

## Scope and evidence

The repository was inspected at commit `17c227b` on branch `main`. Git status was clean. The repository contains a Node.js backend only; no frontend source, tests, CI configuration, container configuration, or project documentation beyond a one-line README was found. `Backend/.env` is ignored and untracked; its contents were deliberately not inspected.

## Observed technology stack

- Node.js with CommonJS modules and Express 5.
- MongoDB through Mongoose 9.
- JWT authentication stored in a cookie and returned in the JSON response.
- bcrypt password hashing.
- Nodemailer using Gmail OAuth2 environment variables.
- Ledger-derived account balances and MongoDB sessions for transfer writes.

## Existing API surface

| Route | Purpose | Authentication |
| --- | --- | --- |
| `POST /api/auth/register` | Register a user | Public |
| `POST /api/auth/login` | Authenticate a user | Public |
| `POST /api/auth/logout` | Revoke a token via blacklist | Intended protected behavior, but route has no auth middleware |
| `POST /api/accounts/` | Create an account | User token |
| `GET /api/accounts/` | List current user's accounts | User token |
| `GET /api/accounts/balance/:accountId` | Derive owned account balance from ledger | User token |
| `POST /api/transactions/` | Create account-to-account transfer | User token |
| `POST /api/transactions/system/initial-funds` | Seed funds from a system account | System-user token |

## Findings

### Critical — authorization and transaction-integrity gaps

1. A caller can submit a transfer from any existing account because the transfer controller validates account existence but never verifies that `fromAccount` belongs to `req.user`.
2. Insufficient-funds handling sends a `400` response but does not return. Execution can continue and record a debit and credit, permitting an overdraft.
3. The balance check occurs before the database transaction and without a concurrency control strategy. Simultaneous withdrawals can each see the same balance and overspend it.
4. The initial-funds endpoint does not confirm that the destination account belongs to a permitted recipient. Its authorization model must be explicitly designed before it can be trusted.

### High — correctness and reliability gaps

1. Idempotency is a read-then-create check. Concurrent requests with the same key can race; the unique-index error is not translated into a stable existing-result response.
2. Reusing an idempotency key with a different payload is not rejected as a conflict.
3. On transfer failure, the session is not explicitly aborted or ended; errors are returned in the API response, potentially exposing internal details.
4. The controller includes a 15-second artificial delay inside an open transaction, which worsens contention and failure exposure.
5. A typo in the `REVERSED` idempotency branch calls `res.statu`, causing a runtime error if reached.
6. The generic authentication middleware reads `req.header.authorization` instead of `req.headers.authorization`; bearer-token authentication can fail.
7. Logout can attempt two responses when no token is present because it does not return after its first response.
8. Authentication and controller errors are not centrally handled; several async paths can become inconsistent or leak implementation details.

### Medium — data-model, security, and maintainability gaps

1. Amounts are JavaScript numbers rather than a documented integer-minor-unit or decimal-money representation. The schema permits zero amounts.
2. The ledger schema declares `transaction` nowhere, even though controllers write it. This prevents direct ledger-to-transaction traceability under Mongoose strict mode.
3. Ledger mutation hooks do not protect every MongoDB mutation path, and no application-level policy or test proves ledger immutability.
4. JWT cookies lack visible `httpOnly`, `secure`, `sameSite`, expiry, and environment-specific configuration. Returning the same token in JSON also broadens XSS exposure.
5. No request schema validation, account ownership validation, rate limiting, security headers, CORS policy, request-size policy, or structured logging is present.
6. Email delivery happens inline after committed changes, so a mail-provider delay can slow the API; provider configuration is verified at module load.
7. `systemUser` is misspelled as `immutale`, so the intended immutable schema option is ineffective.
8. The README does not document setup, endpoints, environment variables, architecture, or safe local operation.

## Baseline verification

| Check | Result | Evidence |
| --- | --- | --- |
| Git status | Passed | Clean `main...origin/main` working tree |
| JavaScript parsing | Passed | `node --check` completed successfully for every backend `.js` file |
| Automated tests | Not available | `npm test` exits 1 with `Error: no test specified` |
| Runtime integration | Not run | Requires safe test configuration and a MongoDB deployment mode that supports transactions |

The required `rtk` wrapper could not initialize because its Claude configuration directory was unavailable. Direct read-only PowerShell commands were used as the fallback.

## Recommended first milestone

Stabilize the existing backend before expanding features: establish an executable test harness and local MongoDB replica-set test environment; then harden authentication, ownership checks, amount validation, transfer atomicity, idempotency, and ledger linkage. Do not introduce microservices, Redis, containers, Kubernetes, or ML until this core path is verified.

## Approval needed

Approve a focused **Core Transfer Integrity** design. The design will compare a ledger-only optimistic approach with an account-balance conditional-update approach, define money representation and idempotency semantics, and specify the test matrix for concurrent transfers and duplicate requests.
