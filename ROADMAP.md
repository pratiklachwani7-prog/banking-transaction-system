# Roadmap

Design and implementation plans through Milestone11 are explicitly approved. No repeat gate remains. Latest user request extends scope toCI/CD; production deployment and12/Kubernetes are excluded.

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
| 11: CI/CD | Implemented/local green:131 backend,9 Redis,14 frontend plus actual Compose/browser and policy/linter/audits. Localedff371 push rejected: PAT lacks workflow scope. Hosted runs/registry publication externally blocked; not fully complete |

Docker Desktop Linux/WSL2 daemon now responds; the previous missing runtime blocker is resolved. Complete remaining work in dependency order and publish verified milestones. Configuration alone does not establish container acceptance.

Later separately approved work includes deployment TLS/secret operations, backup/restore, database roles, multi-node resilience, operational monitoring and evaluated fraud models. Legacy migration requires inventory, verified backup, disposable rehearsal and separate approval. Never automatically convert old money, drop indexes, repair reconciliation findings or delete persistent volumes.
