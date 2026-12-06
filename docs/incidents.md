# Local incident response and controlled failure drills

This runbook covers only the positively owned fictional banking namespace/context. It is not permission to experiment against another cluster, developer database or production data. Start by confirming the dedicated `.git/kubernetes/kubeconfig`, contextkind-banking-lab, namespace ownership marker and current retained PVC identities. No automatic repair, index changes, data restoration, deletion of namespace/PV/PVC/cluster, Docker prune or OS settings change is authorized.

## Triage sequence

1. Record onset/time and the observable symptom. Check node pressure, pod/deployment readiness, recent restarts/events, PVC binding and disk/host memory before assuming an application defect. Metrics-target `up` and application readiness are different observations.
2. Inspect protected metrics and allowlisted structured logs using request/event correlation. Never dump Secrets, kubeconfig, environment, headers, cookies, raw request bodies, passwords or private reasons into an incident artifact. A route template and stable failure category are useful; account/amount details are not required.
3. Distinguish expected rejection from failure. Insufficient funds, stale revisions, access denial and idempotency conflicts normally return4xx and should not trigger a server5xx alert. A caller receiving an uncertain financial acknowledgement must retry its exact same key/payload, never invent a new payment.
4. Check dependencies/collectors. A failed queue collector may retain old counts rather than fresh zero; inspect its success/last-success metrics. Redis outage may deny authentication while an already authenticated payment still commits its durable Mongo outbox. Mongo remains financial authority.
5. Recover only the affected owned process/deployment using normal controllers and compatible image/config revisions. Preserve all volumes. Check read-only reconciliation and unique notification receipts after recovery; delivery success or a green scrape alone cannot establish financial correctness.
6. Record detection/recovery times, actual metrics/log evidence, alert state transitions, financial checks and limitations. Compute MTTR from measured timestamps; do not invent an improvement or infer production availability from a single local drill.

## Signal-to-action mapping

| Signal | Interpret and investigate | Recovery acceptance |
| --- | --- | --- |
| API target/ready missing | Pod state, startup/index/dependency readiness, endpoint membership, event-loop/load and process logs | Expected replicas ready, Service serves requests, protected scrapes recover |
| Mongo connection unavailable | Stateful pod, retained mount/PVC identity, writablebankRs primary and actual connectivity | Same data mount, primary ready, read-only reconciliation healthy |
| Redis unavailable | Stateful pod/service/AOF and actual client reconnection | Authentication policy recovers, relay republishes durable intent, one receipt/event-recipient |
| Worker missing/backlog/lag | Ready worker replicas, BullMQ attempts/leases, queue state and relay collector freshness | Work drains after restart; no duplicate effects/receipts; terminal failures remain visible |
| Reconciliation unknown/stale | Last attempted/successful scan, collector errors and supported scan cap | A complete successful current scan, never a fabricated healthy default |
| Actual discrepancy | Stop new exploratory writes, preserve evidence and retained storage; inspect typed findings | Separate diagnosis/approval required; no automatic financial repair |
| High5xx/p95 | Sufficient request sample, dependency/load indicators and normalized route timings | Normal window recovers with business4xx excluded from server error numerator |
| Host/volume pressure | C: free space, Windows headroom, kind node pressure and I/O | Stay above approved floor; operator frees space or approves a separate migration |

## Approved synthetic experiments

Use a private fixture created by the guarded deployment runner. Capture initial balances, transaction/journal counts, receipt identity count, PVC UIDs, pod UIDs and actual reconciliation. Use only bounded generated fictional traffic. Do not run simultaneous heavy Compose and Kubernetes load.

- API pod replacement: terminate one owned API pod, observe controller replacement/Service readiness, verify traffic and same-key replay, then compare financial state. This is local restart recovery, not multi-node HA.
- Worker outage: temporarily scale only owned workers to0, commit a small controlled fictional transfer through existing authenticated API, observe queue/outbox backlog and pending receipt, restore2 workers, and require exactly one durable receipt per event/recipient. Preserve/reuse the operation key.
- Redis interruption: temporarily stop the owned Redis workload, verify authentication fails with configured503 and existing-session payment intent remains durable, restore Redis, and verify producer/limiter/relay reconnect and receipts deduplicate. Do not flush Redis or delete its volume.
- Mongo interruption: temporarily stop only the owned stateful pod, observe unavailable/readiness signals and sanitized failures, then require same-volume restart and current read-only reconciliation. Do not modify/corrupt retained financial records to force an alert.
- Bounded load and delayed processing: generate measured traffic/work without changing safety predicates; observe histograms/active requests/lag. Restore worker/replica settings and require healthy reconciled state afterwards.

For actual alert demonstrations, the separately named `k8s/monitoring/drill/alerts.yml` shortens selected windows to5seconds. It is not the normal policy. Record the original ConfigMap/rules, apply only to the owned Prometheus config, wait for projected file content, reload by a controlled process signal, and inspect Prometheus API pending→firing→resolved. Restore normal rules and verify their loaded state. No external alert notification is configured. `promtool test rules alerts.test.yml` proves rule semantics with synthetic inputs; it is not a substitute for actual failure observation.

## Educational SLI/SLO and rollback

An initial availability SLI is served requests excluding server5xx from the good count; expected4xx are served business outcomes. A documented99% local educational objective gives an illustrative1% error budget, not a contractual SLA. Minimum traffic prevents tiny samples being misrepresented. Histogram p95 is an aggregate quantile estimate, not the maximum request time, and metrics counters reset on process restart. State the exact observation window and sample size in reports.

For configuration/image rollback, select a previously verified compatible revision that understands current version2/reversal/outbox records. Preserve volumes and use normal rollout/undo with readiness and graceful termination. Observe real traffic and post-rollback reconciliation. Restoring a binary does not restore a database or prove backup quality. Stop and seek the separately required approval if schema/data repair, storage migration, public deployment, administrator settings or other destructive actions become necessary.

Record actual postmortem findings: trigger, detection, impact, timeline, contributing evidence, recovery, financial checks, what remains unproven and follow-up tests. Distinguish causality from correlation; e.g. slow lease requests plus etcd I/O latency can support a leader-election diagnosis without proving a single exclusive host cause.
