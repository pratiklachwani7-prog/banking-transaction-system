# Roadmap

## Verified existing foundation

Authentication/account authorization, integer-paise atomic idempotent transfers with paired immutable ledger, designated fictional issuance and read-only snapshot reconciliation were published in `0469c11` and are now merged through PR#1. The 43-test foundation remains a mandatory regression baseline. No production deployment or availability claim is made.

## Approved current three-feature session

All Features4–6 design and plan approvals are explicitly satisfied. Continue autonomously through all three and record actual evidence in the verification report.

| Feature | Current status |
| --- | --- |
| 4: Owned history/audit | Implemented/reviewed; actual staged-tree complete suite57/57 passed; publication in progress |
| 5: Secure lifecycle | Implemented/reviewed/integrated; targeted17/17 and actual staged-tree complete suite74/74 pass; publication next |
| 6: Compensating reversals | Implemented/reviewed; actual staged complete suite89/89 pass; publication next |

Feature4 is complete/pushed as0e65690 with matching remote ref; published new-feature counter is **1/3** until Feature5 push is verified. The latest request extends the target through Milestone10; it does not revoke Features4–6 approval. Never count the prior foundation or planning/documents as new features.

## Milestones7–10: current extended target, completed-document approval pending

1. Integrated React/TypeScript customer and administrative frontend using actual API contracts and isolated browser E2E.
2. Bounded isolated performance measurement, query evidence and justified before/after optimization.
3. Justified Redis abuse limits plus durable outbox/one background queue for nonfinancial notifications.

4. Replica-set-aware Docker/Compose local development, requiring actual build/startup/network/persistence/regression evidence. Local Docker runtime was unavailable at discovery; configuration alone cannot count as verified.

Existing specification sections6–9 and the combined plan are now explicitly approved; no repeat gate remains.7frontend implementation/testing is in progress;8guarded harness is in progress with measurements waiting for frontend acceptance;9Mongo outbox components are green but realRedis/request-path integration unverified;10requires realDocker availability. Milestone11/CI/deployment and later phases are explicitly excluded.

## Later phases and safeguards

Legacy migration requires inventory, verified backup/restore, disposable rehearsal and separate approval; no automatic conversion/index dropping. Operational TLS/secrets/rotation, abuse controls, database roles, backups, multi-node resilience and deployment require their own acceptance criteria.

Kubernetes, backend replicas/load balancing/HPA, Prometheus/Grafana/central logs/tracing, cloud/IaC and evaluated fraud models/MLOps follow trustworthy data and justified system requirements. No paid infrastructure, deployment, merge or history rewrite is authorized by this roadmap.
