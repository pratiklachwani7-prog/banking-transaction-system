# Milestone 13 backend observability review

Date: 2026-12-06. Scope: source review and isolated native tests, before final monitoring runtime acceptance. This report does not certify Kubernetes scrapes, dashboards or drills.

Reviewed the metrics registry/listener, structured logger, active observer adapter, API startup/shutdown/middleware, financial completion wrapper/controllers, Redis limiter readiness, queue processor, relay runtime/scheduler and read-only operational collector against the approved combined Milestones 12–13 design. Existing financial core behavior and persisted fixture data were not changed by this review.

## Correctness and privacy findings

Financial outcomes are recorded outside the retried database callback, after commit/replay resolution. Rollback emits no new acknowledgement; lost acknowledgement resolution is a replay acknowledgement. The wrapper preserves the original financial result/error and supplies only fixed operation/outcome and validated correlation fields. Metrics are explicitly operational counters, not durable ledger totals.

HTTP labels use finite methods, route templates and status classes; unmatched paths share `unknown`. Structured logging allows fixed events/categories and validated UUID/ObjectId/event correlation, without serializing arbitrary requests, errors or financial input. Correlation identifiers are not metric labels. The dedicated listener requires bearer authorization with timing-safe comparison; query credentials do not authorize a scrape, and the ordinary application does not expose `/metrics`.

Queue and relay observers preserve processing return values/error identity, restore active counts in `finally`, and distinguish retry/terminal attempts. Read-only reconciliation runs outside scrape callbacks, prevents overlapping scans and stops recording after shutdown. Invalid/failed/stale reconciliation remains unknown. Operational collection uses bounded reads and retains previous observations with failed collector status rather than inventing zero counts. Relay-only global outbox/queue series avoid multiplication across worker/API replicas.

## Defect reproduced and fixed

The metrics helper caught synchronous injected logger errors but did not observe a rejected promise from an asynchronous injected logger. A strict subprocess reproduction terminated with exit code 1 immediately after a financial acknowledgement observation. The normal structured logger already protected asynchronous sinks, but the exported telemetry injection boundary did not provide the same guarantee.

Added a regression that invokes financial and reconciliation observation with a rejecting asynchronous logger in a subprocess using `--unhandled-rejections=strict`. The helper now attaches a rejection handler to asynchronous observer results while preserving its return value. The subprocess completes normally and the financial acknowledgement count remains one. This changes no financial transaction, durable receipt or retry behavior.

## Integration observations and resolution

- Resolved in the integrating working tree: API telemetry defaults to loopback; the Kubernetes API monitoring patch explicitly sets `METRICS_HOST=0.0.0.0` for pod-IP scraping. Worker/relay bind their private listener to all pod interfaces. Bearer authorization and private Services remain required.
- Resolved in the integrating working tree: invalid telemetry configuration remains a startup error, while a runtime API exporter bind failure logs fixed `metrics_startup_failed`/`METRICS_UNAVAILABLE` and permits the API to start. This matches worker/relay availability behavior. The implementation owner reports focused API/exporter integration tests passed; actual cluster exporter acceptance remains pending.
- API reconciliation observation was being integrated independently by the implementation owner and was not changed by this reviewer.

Final full regression and actual cluster verification remain required. Resolving source/configuration findings does not establish runtime scrape or alert success.

## Fresh verification

All commands ran from `Backend` using disposable replica-set helpers where database access was required. No developer database URI, existing persistent database, Docker/Kubernetes resource, Git index or remote branch was modified.

1. Before the fix: `rtk node --test --test-concurrency=1 test/observability-logging.test.js test/observability-metrics.test.js test/observability-http.test.js test/observability-workers.test.js test/observability-financial.test.js` — **26 passed, 0 failed**, 10,518.1457 ms.
2. RED: `rtk node --test --test-name-pattern="rejected asynchronous injected" test/observability-metrics.test.js` — **1 failed**, subprocess exited 1 with the synthetic observer rejection, 575.7518 ms.
3. GREEN: `rtk node --test --test-concurrency=1 test/observability-metrics.test.js test/observability-http.test.js test/observability-financial.test.js` — **15 passed, 0 failed**, 6,188.6951 ms. Includes real driver retry, rollback, committed observer failure, lost commit acknowledgement/replay, HTTP privacy, listener authorization and startup cleanup.

Final full regression and actual monitoring acceptance remain the responsibility of the integrating session; these targeted results do not replace them.
