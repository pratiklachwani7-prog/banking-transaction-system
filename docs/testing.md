# Verification boundaries and observability tests

Run backend tests from `Backend` with `rtk npm test`; syntax checks use `rtk npm run check`. The database helper owns a disposable replica set and never reads the developer `.env` or uses an existing MongoDB URI. Do not redirect tests toward retained Docker/Kubernetes banking fixtures. [Docker](docker.md), [Kubernetes](kubernetes.md) and dated verification reports describe their separately owned acceptance environments.

Milestone13 targeted suites cover strict log redaction/correlation, finite metric labels and authentication, aborted request accounting, stale/failed reconciliation, readonly operational collection, worker results/error identity and non-overlapping scheduler shutdown. Financial tests exercise a real transient driver retry, rollback, post-commit throwing observer, lost commit acknowledgement/replay and scoped conflict, checking durable paired journal entries. A subprocess using `--unhandled-rejections=strict` verifies that a rejected asynchronous injected logger cannot terminate financial observation.

From `Backend`, execute:

```powershell
rtk node --test --test-concurrency=1 test/observability-logging.test.js test/observability-metrics.test.js test/observability-http.test.js test/observability-workers.test.js test/observability-financial.test.js
rtk node --test test/monitoring-config.test.js
```

The [source review](verification/2026-12-06-observability-review.md) records actual RED/GREEN results. [Monitoring tool evidence](verification/2026-12-06-monitoring-tools.md) records executed pinned-image promtool checks and synthetic rule cases. Rule fixtures validate expressions/timing; they are not captured dashboard data. Actual per-pod scrape values, Grafana datasource/dashboard queries/screenshots, pending→firing→resolved alerts, controlled dependency interruption and financial recovery require runtime acceptance. Neither configuration nor targeted native tests certify those results.
