# Banking frontend

Milestone 7 is implemented and locally verified on 2026-12-05. The React/TypeScript/Vite application in `Frontend/` presents the existing banking API as **Aster Ledger**, an educational simulation using fictional INR. The backend remains authoritative for identity, permissions, balances and transaction outcomes. This document records native local verification; container acceptance is recorded separately in the Docker verification report.

## Run locally

Use a supported Node version from `Frontend/package.json` (verified here with Node 26.13.0). From `Frontend`:

```powershell
rtk npm ci
rtk npm run dev
```

Open `http://127.0.0.1:5173`. Vite forwards relative `/api` requests to `http://127.0.0.1:3000`; `API_TARGET` can change that development target. Start the backend using its documented environment configuration with `APP_ORIGIN=http://127.0.0.1:5173`. Do not place server secrets in Vite environment variables. `rtk npm run build` creates static assets in `Frontend/dist`; an ordinary static host must also route `/api` to the backend and preserve the same-origin cookie arrangement. See the Docker runbook for the complete container topology.

## Implemented workflows

- Customers can register, sign in, restore their cookie session after reload and sign out. Protected routes handle revoked sessions and server authorization failures.
- The dashboard loads owned accounts and balances from the API. Account views support creation, nickname changes, lifecycle display and explicit review before closing a zero-balance account.
- Transfers use entry, review and confirmation steps. A connection interruption retains the operation key for an explicit retry of the same intent. Successful transfers link to transaction details and paired ledger entries.
- Account history supports filters, transaction lookup, keyset pagination, summaries and CSV statement links. Transaction details show compensating reversal relationships while preserving original records.
- System users can monitor accounts and transactions, change account state with a reason and revision, issue fictional funds, submit full compensating reversals, inspect read-only reconciliation and read the audit timeline. Backend permissions enforce these operations independently of the UI.

The desktop sidebar becomes a compact mobile navigation bar. Forms use associated labels, error/status announcements and visible focus treatments. The latest browser run verified no horizontal overflow at 390 × 844. This is a focused browser/accessibility check, not a screen-reader certification.

## Financial and session boundaries

`src/lib/money.ts` parses decimal rupee text lexically with integer/BigInt arithmetic and sends integer `amountPaise`. It rejects zero, negatives, exponent notation, grouping separators, excess fractional digits and values above the API limit. Integer balance and aggregate-string formatting does not multiply floating-point values by 100.

The API client uses same-origin cookies; bearer tokens are not stored in localStorage or sessionStorage. Session restoration calls sanitized `GET /api/auth/me`. A 401 expires client identity even if the error body is malformed. Sensitive API responses use backend `Cache-Control: no-store`. Client role checks improve navigation; they do not grant authority.

Operation keys are scoped to the current actor and canonical payload. The frontend keeps a key while retrying an uncertain operation and changes it when the actor or payload changes. These pending keys live in component memory: navigating away or reloading loses that in-memory intent. The UI therefore does not claim cross-reload retry deduplication. The backend enforces scoped idempotency, atomic writes, account state and available funds.

Resource loading clears previous results when the resource changes and ignores aborted requests, including late successful completions. A regression test first demonstrated that an old account response could replace a newer account; the abort guard now prevents that stale display.

## Fresh verification

Run these commands from `Frontend`:

| Command | Actual result on 2026-12-05 |
| --- | --- |
| `rtk npm test` | 14/14 tests across 5 files passed |
| `rtk npm run lint` | Passed |
| `rtk npm run typecheck` | Passed |
| `rtk npm run format:check` | Passed |
| `rtk npm audit` | 0 vulnerabilities |
| `rtk npm run test:e2e` | Production build and 2/2 actual Edge browser tests passed in 15.2 seconds |

The final production build processed 35 modules. Output was 306.81 kB JavaScript (94.27 kB gzip), 23.05 kB CSS (6.03 kB gzip) and 0.60 kB HTML (0.36 kB gzip). These are bundle sizes, not runtime performance measurements.

The browser suite uses the installed Microsoft Edge channel and requires no browser download on this verified host. `playwright.config.ts` starts `Backend/test/helpers/e2e-server.js` on loopback port 4173. That owned harness serves the built frontend and actual API, starts a disposable MongoDB replica set, generates a runtime-only JWT secret and fixture password, and stops its owned resources afterward. It does not load the developer's `.env` or use an existing bank database. Keep port 4173 available. Test accounts use fictional `example.test` addresses; no reusable system password is documented or committed.

The customer/system test registers a customer, creates and closes accounts, changes a nickname, proves ordinary admin denial, issues fictional funds, freezes/unfreezes an account, and transfers exactly ₹100.29. It aborts delivery **after the backend commits**, retries the same key, and verifies the original transaction ID and exact balances (89,971 and 10,029 paise). It checks paired journal entries, filtered history, summary/CSV links and insufficient-funds rejection. An actual system reversal restores balances to 100,000 and zero paise, customer details omit the private administrative reason, reconciliation is healthy and the audit event is visible. The second test checks mobile session restoration, API/UI admin denial and revoked-session handling.

Unit/component coverage includes exact money rules, request/error handling, operation-key reuse/separation, accessible fields and stale-resource isolation. Browser acceptance ran in Edge only; other browser engines and assistive technologies remain additional coverage opportunities.

## Local visual evidence

The latest real browser run generated these ignored local artifacts:

- `Frontend/artifacts/customer-desktop.png` — 1440-pixel desktop customer dashboard.
- `Frontend/artifacts/customer-mobile.png` — 390-pixel mobile customer dashboard; visually reviewed with no clipped content.
- `Frontend/artifacts/admin-audit.png` — system audit timeline after the reversal.

Desktop and mobile screenshots were visually reviewed after the final run. `Frontend/artifacts/e2e-fixtures.json` contains only synthetic account IDs, not passwords or tokens. `artifacts`, `test-results`, `playwright-report`, `dist`, `node_modules` and TypeScript build-info files are ignored and are not source deliverables. Rerun the browser suite to regenerate screenshots. No hosting, external publication or deployment was performed as part of this frontend work.
