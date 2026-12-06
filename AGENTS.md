# Transaction Integrity & Fraud Intelligence Platform

This repository is an educational banking simulation. Use fictional data only; do not add real banking credentials or expose secrets.

## Working agreement

1. Read `HANDOVER.md`, `ROADMAP.md`, and relevant documentation before changing behavior.
2. Inspect the implementation and Git state before proposing changes.
3. For non-trivial changes, create a dated design specification in `docs/superpowers/specs/` and obtain approval before planning or implementation.
4. Create an approved implementation plan in `docs/superpowers/plans/` before substantial implementation.
5. Add a failing automated test before changing production behavior where applicable; run fresh verification before claiming completion.
6. Protect financial integrity: validate inputs, enforce authorization, preserve ledger immutability, use atomic database transactions, and design idempotency for concurrent requests.
7. Keep documentation accurate. Label unimplemented work as proposed or deferred, never as complete.
8. Routine commits and pushes of approved, completed, verified milestones are authorized. Do not deploy, merge, delete data, provision paid infrastructure, force-push, or rewrite history without explicit authorization.

## Git and milestone workflow

Inspect status, branch, remote, history, synchronization and applicable branch protection before Git decisions. Review the diff, verification, documentation and secrets before staging only intended files. Use Conventional Commits (`type(scope): description`), with a body for substantial changes. Push verified milestones to the appropriate existing remote branch and verify the result; never bypass protection. Preserve unrelated changes and report network or authentication failures. Use feature branches and pull requests when appropriate. Report the commit hash, branch, push status, tests, decisions, learning topics and remaining limitations at each major milestone.

## Current phase

Milestones1–10 are published/verified;11 hosted CI now passes (run47609376734). Manual GHCR delivery is blocked by default-branch workflow registration pending normal reviewed PR2 merge, not the old push-scope failure. Latest authorized scope extends through12/Kubernetes and13/observability, whose completed combined spec/plan require the presented consolidated approval before implementation. Do not repeat satisfied11 approvals or merge to bypass delivery registration. See HANDOVER and hosted-CI evidence for exact current state.14/cloud,15/ML and public production deployment remain excluded. Historical audit findings describe pre-foundation behavior.

## Test and data boundaries

- Run tests from `Backend` with `rtk npm test` and parsing checks with `rtk npm run check`.
- Tests must use the owned disposable replica-set helper, never `.env`, `MONGODB_URI`, or an existing database. Preserve real database contents and indexes.
- Monetary APIs accept integer `amountPaise`; never silently reinterpret old `amount` values.
- New financial writes go through the transaction service, including fictional issuance. Preserve scoped uniqueness, paired journal entries, atomic balances and key-safe retry behavior.
- Reconciliation is read-only. Never add automatic repair, legacy conversion, index dropping or `syncIndexes` as a convenience.
