# Kubernetes resume and cold-start correction — 2026-12-06

This report covers the existing owned `kind-banking-lab` context and namespace `banking-verification-1796533643097-c76222`. It supplements the earlier successful financial/browser/scaling/pod-recovery/rolling-update acceptance; it does not replace that evidence or recreate its financial fixtures. Times below are UTC (IST is UTC+05:30).

## Actual interruption state and diagnosis

The node and system pods had resumed after a container-runtime/sandbox restart around09:23UTC. MongoDB and Redis PVCs remained Bound. MongoDB was running but not primary; API/relay/worker dependency init containers were failing and frontend was waiting for the API. Redis recovered normally. No application data, index, namespace, PVC or cluster was deleted or reset.

Mongo's startup log recorded `HostNotFound` for its own persisted member name `mongo-0.mongo:27017`, followed by `No host ... maps to this node` and replica state `REMOVED`. The stored replica-set member remained exactly `mongo-0.mongo:27017`; once CoreDNS was healthy, that name resolved to the current Mongo pod address. This demonstrates a startup self-identification/DNS ordering failure, not missing financial records or a need to rewrite the replica-set configuration.

After checking namespace ownership, pod labels and storage identity, only `mongo-0` was replaced. Mongo became primary again; API2/worker2/relay1/frontend1 recovered through their existing init retries. At09:33:13UTC, authenticated read-only verification confirmed balances999/9001paise, healthy reconciliation with4 accounts/15 transactions/30 journal entries and15 unique notification receipts. The original PVC UIDs and bound PV names were unchanged.

## Corrective changes and RED→GREEN evidence

1. `k8s/base/mongo-dns.js` implements a bounded pure DNS guard. The Mongo init container runs `mongosh --nodb`, waits for the stable member name to resolve to its own Downward API `status.podIP`, and uses writable `/tmp` as HOME. A120-second process deadline bounds stuck resolver calls. It performs no database command or replica-set reconfiguration. Headless Service `publishNotReadyAddresses` lets discovery succeed independently of Mongo primary readiness.
2. Actual execution exposed a `mongosh --eval` parser error for top-level `await` inside a try block. An async IIFE fixes that syntax. The manifest regression compiles the complete eval argument, preventing this failure from passing static tests again.
3. Actual events also showed5-second `mongosh` startup/liveness timeouts restarting a healthy database under host I/O pressure; exit0 was graceful kubelet termination, not OOM. Mongo startup/liveness now test its TCP listener, while readiness still executes the authoritative `isWritablePrimary` plus `bankRs` check with a15-second timeout/period. This separates process health from costly primary-readiness evaluation rather than disabling the latter.

Initial guard assertions and two pure DNS tests failed before implementation (6/9 passed). The guard passed9/9 after implementation. The new process-probe semantic regression then failed against the old exec-based liveness (7/8 passed). Final combined config/DNS acceptance passed10/10, zero failures/skips,436.6075ms; subsequent verification includes the eval compile assertion.

The corrected guard was applied only as its generated ConfigMap and Mongo StatefulSet pod template; `bank-config`, bootstrap, PVCs, replica-set configuration and all financial collections were preserved. A guarded rolling replacement exited the DNS init successfully and became primary. Fresh certification at09:41:55UTC again confirmed all required replicas, exact999/9001 balances, healthy15/30 reconciliation and15 unique receipts.

## Same-node cold restart acceptance

One coordinated stop/start of the **same positively labelled kind node container passed**. The [sanitized actual cold-restart proof](2026-12-06-kubernetes-cold-restart.json) records the09:42:34–09:47:14UTC procedure. Docker container ID, Kubernetes Node UID and both PVC/PV identities remained identical; the cluster and namespace were not recreated. Pod IPs changed while their persistent identities remained intact.

The self-DNS init executed again at09:44:37–09:45:46UTC and exited0; its69-second total includes shell startup and the bounded DNS wait, so it is not presented as a pure DNS latency measurement. Mongo became primary without reconfiguration. At09:46:25UTC, API2/worker2/relay1/frontend1 were ready and authenticated certification again found balances999/9001paise, healthy4-account/15-transaction/30-journal reconciliation and15 unique receipts. Measured recovery to that certification was231,287ms from procedure initiation; a subsequent45-second observation found all application pods ready with no additional restarts. This is an observed local recovery, not a production SLA or uninterrupted service claim.

No Docker remove, cluster/namespace recreation, PVC/PV deletion, replica-set reconfiguration, financial repair or bootstrap repetition was performed. The actual runtime remains available for the next approved milestone.

## Boundaries

The one-node lab can demonstrate recovery and retained local storage, not multi-node high availability or backups. A namespace is not an enforced network-policy boundary on default kindnet. Liveness listener checks do not certify financial health; actual primary readiness, authenticated API checks and read-only reconciliation remain separate evidence. No sensitive environment, password, JWT, authentication cookie or database contents were printed in diagnostics. Existing private fixture state is used only in memory to authenticate the owned synthetic verification.
