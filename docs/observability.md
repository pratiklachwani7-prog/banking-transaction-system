# Monitoring and observable reliability

Milestone13 uses the approved lightweight design. The monitoring overlay/configuration is implemented and its five security/provisioning tests pass; actual image execution, scrape, dashboard and alert evidence must be recorded by the runtime acceptance before calling monitoring complete. No measurements in dashboards are hardcoded demonstrations.

## Topology and privacy boundary

```mermaid
flowchart LR
  API[API pods: protected9464] -->|headless DNS per pod| P[Prometheus]
  W[Worker pods: protected9464] -->|headless DNS per pod| P
  R[Relay: protected9464] -->|headless DNS per pod| P
  K[Namespaced kube-state-metrics] --> P
  P --> G[Grafana provisioned dashboards]
  Local[Operator: loopback port-forward] --> G
  Local --> P
```

Every application process exposes a separate internal9464 listener only when configured. Prometheus reads `METRICS_TOKEN` from a selected runtime Secret key; no bearer token is stored in its ConfigMap. The frontend proxy has no metrics route. Per-role headless Services publish pod addresses, including unready targets, so scrape counters are not mixed behind an API Service load balancer. Prometheus itself needs no Kubernetes API token. Only kube-state-metrics mounts a service-account token, with a namespace-scoped Role restricted to get/list/watch pods, Deployments, ReplicaSets and StatefulSets. It neither reads Secrets nor writes financial data. Default kind networking does not enforce NetworkPolicies; this is a trusted local cluster, not public hardened isolation.

No user/account/request/transaction IDs, emails, keys, amounts, private reasons, credentials or raw URLs belong in metric labels. Structured logs may carry validated internal request/event correlation through a strict allowlist; labels remain finite operation/outcome/role/route/method/status/dependency enums. Expected insufficient-funds and permission4xx are business outcomes, not server-error alerts.

## Implemented files and real measurements

- `k8s/monitoring/kustomization.yaml`: optional overlay over the core application.
- `resources.yaml`: private Services, bounded non-root monitoring Deployments, retained PVCs and minimal namespaced exporter RBAC.
- `*-metrics-patch.yaml`: application9464 ports and runtime Secret references.
- `prometheus.yml`:15-second scrape,5-second timeout and per-pod DNS discovery.
- `alerts.yml`, `alerts.test.yml`: normal PromQL rules and synthetic promtool unit fixtures.
- `drill/alerts.yml`: explicitly separate five-second failure-drill windows; never the normal operating thresholds.
- `grafana-*.yml`, `dashboards/*.json`: immutable provisioned datasource and four actual-metric dashboards.

The application dashboard shows request rate, target reachability, p50/p95/p99 from histograms, server-error ratio, active requests and readiness. Target reachability is labelled accordingly; it does not prove every business operation works. Financial panels show operational acknowledgement outcomes, last read-only reconciliation health/age/issues, replay/conflict/rejection rates. Command counters reset on process restart and cannot certify absolute durable ledger totals; reconciliation remains authoritative. Unknown health is-1, discrepancy0, healthy-at-last-scan1; a stale scan is not current health.

Background panels show actual queue states, durable outbox states/oldest pending age, attempt outcomes/duration and collector success. Global queue/outbox gauges come from relay only and use `max`, not sums of replicated snapshots. A failed collector can retain last-known values; its success/freshness signals must be consulted rather than treating failure as zero backlog. Infrastructure panels show per-process RSS/CPU/event-loop lag and namespaced pod readiness/restarts/requests/limits. Process memory is not whole-node memory, and configured requests are reservations rather than measured consumption.

## Images, storage and resource budget

Official metadata was inspected before configuration: Prometheusv3.16.0, Grafana13.3.2 and kube-state-metricsv2.20.0, each pinned to an immutable manifest digest in the manifests. Metadata inspection is not a pull/runtime claim. Use only the node's Linux/amd64 platform when exporting for kind; Docker29's containerd store can otherwise retain an index referring to absent foreign-platform blobs. No Docker storage migration or destructive cleanup is part of setup.

Prometheus requests100m/128Mi, limits500m/384Mi, retains at most24hours/512MB on a1Gi Retain PVC. Grafana requests100m/128Mi, limits500m/384Mi, with a256Mi Retain PVC. The state exporter requests25m/32Mi, limits250m/96Mi. Each is single-replica; Prometheus/Grafana use Recreate to keep one writer on local storage. Retained PVCs survive pod replacement but do not survive arbitrary kind-node deletion and are not backups. Normal operation never deletes namespaces, clusters, PVs or PVCs.

Check current disk/memory before new pulls or updates. The approved floor is3GiB free C:, with8GiB target before additional monitoring images. Do not prune old user resources or modify Windows/Docker disk-image settings automatically. Stage monitoring after healthy core acceptance and monitor actual pressure; a healthy Linux memory condition alone does not prove Windows headroom.

## Safe application and inspection

The complete overlay includes the core base. **Do not apply it blindly to an already bootstrapped namespace:** a guarded renderer must substitute the positively owned namespace/image aliases, preserve the Namespace verification annotation and the existing `SYSTEM_ACCOUNT_ID`, and retain its private runtime Secret. The core base intentionally has an empty issuer ID. The final runtime report records the exact verified deployment command; never redirect private Secret JSON or kubeconfig into tracked manifests.

Useful non-mutating checks from repository root:

```powershell
rtk proxy node --test Backend/test/monitoring-config.test.js
rtk proxy kubectl kustomize k8s/monitoring --output .k8s-local/monitoring-render.yaml
rtk proxy kubectl --kubeconfig .git/kubernetes/kubeconfig --context kind-banking-lab -n <owned-namespace> get pods,svc,pvc
rtk proxy kubectl --kubeconfig .git/kubernetes/kubeconfig --context kind-banking-lab -n <owned-namespace> port-forward service/prometheus 19090:9090 --address=127.0.0.1
rtk proxy kubectl --kubeconfig .git/kubernetes/kubeconfig --context kind-banking-lab -n <owned-namespace> port-forward service/grafana 13000:3000 --address=127.0.0.1
```

Create the ignored `.k8s-local` directory before using that render-output command. Prometheus UI is localhost19090; Grafana is localhost13000 with `admin` and the privately generated administrator password. Anonymous access/signup are disabled. Never paste or print this password, the metrics bearer or JWT. Stop only the owned port-forward processes when finished; do not remove storage.

Check Prometheus `/-/ready`, `/api/v1/targets`, `/api/v1/query`, `/api/v1/rules` and `/api/v1/alerts`; each expected API/worker pod needs its own target. Grafana `/api/health`, authenticated datasource query and dashboard APIs prove provisioning/connectivity separately from process startup. Generate real controlled traffic and verify query samples change; inspect actual screenshots without traces containing login bodies. Histogram quantiles require enough observations; empty or stale samples must remain visibly absent/unknown.

## Alerting, tracing and limitations

Normal rules cover lost API/relay/worker targets, connection failure, collector failure, delayed/failed work, reconciliation discrepancy or staleness, sustained5xx ratio and p95 latency with minimum traffic. Most infrastructure alerts wait60seconds;5xx/latency/growing queue wait2minutes; actual discrepancy waits15seconds. Rule unit fixtures use synthetic inputs without corrupting retained financial data. The separate drill rules shorten evaluation for owned failure experiments and must be restored afterwards. Prometheus evaluates pending/firing/resolved states; no external notification delivery is configured or claimed.

OpenTelemetry collector/backend and HPA infrastructure are evaluated/deferred under the approved laptop budget. Request/outbox correlation is not distributed tracing. Future tracing should use sanitized W3C context and queue links with no user baggage/financial attributes, only after operational need and resources justify it. See [incident runbook](incidents.md), [approved design](superpowers/specs/2026-12-06-kubernetes-observability.md) and the final dated verification for actual acceptance.
