# Roadmap

## Completed backend foundation — 2026-12-05

- Secure registration/login, strict bearer/cookie sessions, bounded JWTs, revocation, repeatable logout, owner-scoped accounts and persisted system-role authorization.
- Isolated replica-set integration harness, startup/index readiness checks, fictional issuer bootstrap, executable unit/integration/syntax commands and dependency advisory remediation.
- Integer-paise transfers and fictional issuance using conditional balances, MongoDB atomic transactions, scoped idempotency, paired immutable ledger entries, rollback and concurrency verification.
- System-only read-only financial reconciliation with snapshot consistency, structured integrity findings, exact totals and explicit scan limits.
- API/database/security/setup/learning documentation. Fresh suite: **43/43 tests**, no skips; syntax **31 files**; full and production dependency audits **0 vulnerabilities**.

Commit/push evidence is maintained in `HANDOVER.md` and the dated verification report. These are backend capabilities; no frontend or production deployment is complete.

## Current session: three backend features

The latest request activates Features 4–6 only. Reuse the [existing design, sections 1–5](docs/superpowers/specs/2026-12-05-banking-milestones-4-11.md) and [completed combined plan](docs/superpowers/plans/2026-12-05-history-lifecycle-reversals.md) for one required approval. All three are **proposed, not yet implemented; 0/3 complete**.

| Feature | Current gate | Next functional work after joint approval |
| --- | --- | --- |
| 4: Transaction history/audit | Design + plan approval pending | Failing owned-history, cursor/filter, safe-detail and atomic audit tests |
| 5: Account lifecycle | Same joint approval; depends on audit | State/permission/revision/race tests and atomic audited commands |
| 6: Compensating reversals | Same joint approval; depends on history/lifecycle | Full reversal, duplicate-key/original races, immutable lineage and reconciliation tests |

Latest baseline is again **43/43**, syntax **31 files**, full/production audits **0 vulnerabilities**. These verify the existing foundation and do not count as new features. Implementation continues through all three after joint approval. No frontend/Redis/queue/Docker/CI/cloud/ML work is active in this session.

## Earlier eight-milestone roadmap — future scope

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

Earlier checkpoint: **0/8 new milestones complete**. The latest request replaces the immediate execution scope with Features 4–6 above and their single joint approval. Milestones 7–11 remain future proposals; do not implement supporting infrastructure prematurely. See `HANDOVER.md` for the current continuation point.

## Deferred operational and long-term work

- Legacy unit/index inventory, verified backups/restoration and separately approved migration; never automatic conversion.
- TLS/secrets, login/registration rate limiting, abuse controls, database least privilege, monitoring and recovery rehearsal before an Internet-facing deployment.
- Retention policy and incremental/background reconciliation beyond the educational scan cap. The notification outbox is now proposed in Milestone 9; it is not yet implemented.
- Multi-node failover, performance/load targets and deployment evidence.
- Fraud intelligence only after trustworthy transaction data and evaluation criteria. Kubernetes, multiple backend replicas/load balancing/autoscaling, Prometheus/Grafana/central logs/tracing, cloud/IaC and fraud-model evaluation/deployment/MLOps follow successful current milestone verification. Redis and Docker are now explicitly scoped above; microservices and paid infrastructure remain unjustified/unapproved.

No target dates, production-readiness or availability claims are set.
