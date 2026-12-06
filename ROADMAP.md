# Roadmap

Approvals through13 are explicitly satisfied. Complete Kubernetes and observability in order without repeating gates.14/cloud/15ML and public production deployment are excluded.

| Milestone | Actual status |
| --- | --- |
| 1: Authentication/authorization | Implemented and foundation regression verified |
| 2: Atomic idempotent integer-paise ledger | Implemented, concurrent financial integrity verified |
| 3: Reconciliation | Implemented, read-only snapshot/corruption regression verified |
| 4: Owned history and immutable audit | Complete;57/57 staged suite; pushed0e65690 |
| 5: Secure account lifecycle | Complete;74/74 staged suite; pushed4cea083 |
| 6: Compensating reversals | Complete;89/89 staged suite; pushed1978d14 |
| 7: React/TypeScript frontend | Complete/pushed1b622c9:95 backend,14 frontend,2 actual Edge E2E |
| 8: Controlled performance | Complete/pushedbbb5f35;12 real baseline/after runs healthy; redundant query eliminated;99/99 staged regression |
| 9: Redis and background notification queue | Complete/pushed44382cf:123 staged,9 realRedis,2 Edge; restart recovery fixed |
| 10: Docker and Compose | Complete/pushed2fb3324:127 Linux/staged,9 LinuxRedis, actual complete Compose/Edge/outage/persistence |
| 11: CI/CD | Pushedthrough3fadb3a; hostedrun47609376734 SUCCESS131backend/9Redis/14frontend/fullCompose. CDimplemented butactualdispatch404untilnormalreview/mergeworkflowtomain; noGHCRpublication |
| 12: Kubernetes | Complete/pushed `e315a7cb07ca61f7327e4e61ab9d1d6f4c8dc22c`, remote matched: financial/browser/scaling/pod/PVC/rollout/cold recovery;145 staged +14 focused tests green |
| 13: Observability/reliability | Approved; logger/metrics/financial/HTTP/worker modules and monitoring configurations implemented/tested in working tree; actual pinned-image promtool config/rules/five rule scenarios pass. Runtime scrapes, dashboards, alert/failure drills, final regression and publication pending |

Docker Desktop Linux/WSL2 daemon now responds; the previous missing runtime blocker is resolved. Complete remaining work in dependency order and publish verified milestones. Configuration alone does not establish container acceptance.

Later separately approved work includes deployment TLS/secret operations, backup/restore, database roles, multi-node resilience, operational monitoring and evaluated fraud models. Legacy migration requires inventory, verified backup, disposable rehearsal and separate approval. Never automatically convert old money, drop indexes, repair reconciliation findings or delete persistent volumes.
