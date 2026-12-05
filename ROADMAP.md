# Roadmap

Design and implementation plans through Milestone10 are explicitly approved. No repeat gate remains. Milestone11/CI/deployment is excluded.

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
| 9: Redis and background notification queue | Acceptance complete:123/123 final staged,9/9 realRedis,2 Edge; actual restart defect reproduced/fixed; publication next |
| 10: Docker and Compose | Actual application/test images built; final complete workflow, Linux regression and persistence acceptance pending |

Docker Desktop Linux/WSL2 daemon now responds; the previous missing runtime blocker is resolved. Complete remaining work in dependency order and publish verified milestones. Configuration alone does not establish container acceptance.

Later separately approved work includes CI/CD, deployment TLS/secret operations, backup/restore, database roles, multi-node resilience, operational monitoring and evaluated fraud models. Legacy migration requires inventory, verified backup, disposable rehearsal and separate approval. Never automatically convert old money, drop indexes, repair reconciliation findings or delete persistent volumes.
