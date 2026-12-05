# Roadmap

## Completed backend foundation — 2026-12-05

- Secure registration/login, strict bearer/cookie sessions, bounded JWTs, revocation, repeatable logout, owner-scoped accounts and persisted system-role authorization.
- Isolated replica-set integration harness, startup/index readiness checks, fictional issuer bootstrap, executable unit/integration/syntax commands and dependency advisory remediation.
- Integer-paise transfers and fictional issuance using conditional balances, MongoDB atomic transactions, scoped idempotency, paired immutable ledger entries, rollback and concurrency verification.
- System-only read-only financial reconciliation with snapshot consistency, structured integrity findings, exact totals and explicit scan limits.
- API/database/security/setup/learning documentation. Fresh suite: **43/43 tests**, no skips; syntax **31 files**; full and production dependency audits **0 vulnerabilities**.

Commit/push evidence is maintained in `HANDOVER.md` and the dated verification report. These are backend capabilities; no frontend or production deployment is complete.

## Proposed next three major features

1. **Owned transaction history and audit timeline:** paginated, authorized financial history with stable ordering and useful filters; build on immutable transaction and ledger identities.
2. **Secure account lifecycle:** authorized freeze/unfreeze/closure rules, concurrency with transfers, immutable lifecycle audit events and nonzero-balance closure protection.
3. **Compensating transaction reversals:** explicitly authorized reversal requests, immutable offsetting journal entries, duplicate-reversal prevention, recipient-funds policy and reconciliation acceptance.

Each proposal needs a bounded design, acceptance criteria and an implementation plan before production changes. A usable frontend can follow the stable backend contracts; its precise scope remains unapproved.

## Deferred operational and long-term work

- Legacy unit/index inventory, verified backups/restoration and separately approved migration; never automatic conversion.
- TLS/secrets, login/registration rate limiting, abuse controls, database least privilege, monitoring and recovery rehearsal before an Internet-facing deployment.
- Durable notification outbox, retention policy and incremental/background reconciliation beyond the educational scan cap.
- Multi-node failover, performance/load targets and deployment evidence.
- Fraud intelligence only after trustworthy transaction data and evaluation criteria. Redis, microservices, Docker, Kubernetes and paid infrastructure only when a concrete need justifies them.

No target dates, production-readiness or availability claims are set.
