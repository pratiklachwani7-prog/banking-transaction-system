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

Discovery and audit. See `docs/audits/EXISTING_PROJECT_AUDIT.md` for evidence and `HANDOVER.md` for the next approval gate.
