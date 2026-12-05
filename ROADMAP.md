# Roadmap

## Completed backend foundation — 2026-12-05

- Secure registration/login, strict bearer/cookie sessions, bounded JWTs, revocation, repeatable logout, owner-scoped accounts and persisted system-role authorization.
- Isolated replica-set integration harness, startup/index readiness checks, fictional issuer bootstrap, executable unit/integration/syntax commands and dependency advisory remediation.
- Integer-paise transfers and fictional issuance using conditional balances, MongoDB atomic transactions, scoped idempotency, paired immutable ledger entries, rollback and concurrency verification.
- System-only read-only financial reconciliation with snapshot consistency, structured integrity findings, exact totals and explicit scan limits.
- API/database/security/setup/learning documentation. Fresh suite: **43/43 tests**, no skips; syntax **31 files**; full and production dependency audits **0 vulnerabilities**.

Commit/push evidence is maintained in `HANDOVER.md` and the dated verification report. These are backend capabilities; no frontend or production deployment is complete.

## Extended session: next eight milestones

The user has authorized the following scope while explicitly preserving the completed-specification and implementation-plan gates. A [consolidated eight-milestone specification](docs/superpowers/specs/2026-12-05-banking-milestones-4-11.md) is ready for one approval review. No new milestone is implemented or counted complete yet.

| Milestone | Capability | Current status |
| --- | --- | --- |
| 4 | Owned transaction history, summaries/statements and audit timeline | Proposed; specification approval pending |
| 5 | Audited account lifecycle and settings | Proposed; depends on audit foundation |
| 6 | Full compensating ordinary-transfer reversals | Proposed; depends on lifecycle/audit/history |
| 7 | Integrated React/TypeScript customer and administrative frontend | Proposed; no frontend created yet |
| 8 | Isolated baseline/load measurement and evidenced optimization | Proposed; no new benchmark measurements yet |
| 9 | Redis abuse limits, transactional outbox and one background queue | Proposed; real Redis verification requires runtime availability |
| 10 | Replica-set-aware Docker/Compose development environment | Proposed; local Docker currently unavailable |
| 11 | GitHub Actions CI and controlled continuous delivery | Proposed; workflow execution/publication permissions unverified |

Current checkpoint: **0/8 new milestones complete**. After specification approval, prepare and approve the derived implementation plans as required; then continuous implementation proceeds through all milestones and independent work despite optional infrastructure/PR limitations. See `HANDOVER.md` for the exact approval request and continuation point.

## Deferred operational and long-term work

- Legacy unit/index inventory, verified backups/restoration and separately approved migration; never automatic conversion.
- TLS/secrets, login/registration rate limiting, abuse controls, database least privilege, monitoring and recovery rehearsal before an Internet-facing deployment.
- Retention policy and incremental/background reconciliation beyond the educational scan cap. The notification outbox is now proposed in Milestone 9; it is not yet implemented.
- Multi-node failover, performance/load targets and deployment evidence.
- Fraud intelligence only after trustworthy transaction data and evaluation criteria. Kubernetes, multiple backend replicas/load balancing/autoscaling, Prometheus/Grafana/central logs/tracing, cloud/IaC and fraud-model evaluation/deployment/MLOps follow successful current milestone verification. Redis and Docker are now explicitly scoped above; microservices and paid infrastructure remain unjustified/unapproved.

No target dates, production-readiness or availability claims are set.
