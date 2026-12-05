# Implementation plan: read-only reconciliation

**Date:** 2026-12-05. **Status:** Authorized by the user's explicit bounded-third-feature instruction; implemented and acceptance-verified. Publication evidence is recorded in `HANDOVER.md`. **Design:** `../specs/2026-12-05-reconciliation.md`.

1. Define acceptance tests using isolated replica-set fixtures: healthy/empty journals, system-only endpoint, missing or duplicate entries, incorrect amounts/accounts, orphans, balance drift, negative balances, invalid currency/amounts, legacy data and scan overflow. Run the tests before implementation and record the intended failure.
2. Implement `src/services/reconciliation.service.js` with sequential raw reads in one snapshot session, bounded collection scans, integer-safe totals and structured findings. Ensure cleanup in `finally` and no write calls.
3. Add a focused controller and system-authorized router, then register the endpoint before the application's error handler.
4. Run targeted integration tests, inspect read-only behavior with before/after raw fixtures, and run the repository regression suite after financial models and authentication are ready.
5. Document the API, stable issue codes, scan limits, operating constraints and learning concepts. Record actual verification in the shared project report and include this feature in the verified milestone workflow.

No destructive migration, automatic correction or frontend is included. Inconsistent data remains unchanged and requires a separately reviewed recovery procedure.
