# Milestone12: actual Kubernetes acceptance

Date:2026-12-06 (Asia/Kolkata). Scope/design/plan were explicitly approved. This report records executed local orchestration, not production high availability. [Original acceptance JSON](2026-12-06-kubernetes-acceptance.json) and [cold-restart correction/proof](2026-12-06-kubernetes-resume.md) preserve distinct runs.

## Implementation and resource boundary

One existing owned kind0.33.0 cluster `banking-lab`, Kubernetes1.36.4, private kubeconfig `.git/kubernetes/kubeconfig`, context `kind-banking-lab`. No Docker Desktop Kubernetes activation, global-context change, administrator install, OS restart, paid service or cluster recreation. Official kind binary SHA256 was verified before use. Images use source-fingerprint tags and pinned base-image content; Docker29's containerd index issue was reproduced and fixed by exporting onlylinux/amd64 to a temporary archive before kind import. Only that newly created archive was removed; no volumes/cache/unrelated resources were pruned.

Owned namespace `banking-verification-1796533643097-c76222` runs API2, worker2, relay1, frontend1, Mongo1 and Redis1. Mongo bankRs uses stable headless DNS and an explicit bounded initializer, with a separate opted-in empty-database issuer bootstrap. API Service load balancing is demonstrated by two distinct opaque pod UUID response headers. Kustomize, tokenless app service accounts, private Services, resource limits, non-root/read-only app containers and appropriate probes are implemented. Mongo/Redis use Bound Retain PVC/PV identities. No automatic repair, index dropping, data conversion or reconfiguration occurs.

C: fell below the3GiB floor during initial image import; new monitoring pulls were held while independent cached-image/source work continued. The user freed space, and it was actually rechecked around9.6GiB before resuming. Host RAM was initially tight, but Linux available memory, zero swap/memory PSI and Node conditions did not establish an OOM blocker. Early controller/scheduler leader-election timeouts coincided with API/etcd I/O latency and recovered; they were not OOM kills. These are observations, not capacity claims.

## Executed financial, browser and orchestration acceptance

- Actual registration/login/owned accounts, separate fictional issuance, transfer/replay/full reversal and authorization.
- 100 simultaneous distinct debits:10 committed/90 insufficient. Competing reversal keys:1 committed/1 rejected. Ten simultaneous identical keys:one effect/nine replay acknowledgements.
- History/exact statements, settings/freeze/unfreeze/closure, customer/admin browser paths and responsive desktop/mobile screenshots. At least two API pod UUIDs observed.
- Healthy read-only reconciliation:4 accounts,15 transactions and30 linked journal rows;15 unique event receipts. Exact balances999 and9001paise.
- API and workers scaled2→3→2 without changing that state. API/worker/Mongo/Redis pod replacements had new UIDs and recovered; recorded local recovery checks6,803/7,927/7,954/7,882ms respectively.
- Configuration-only rolling update and undo completed under258 continuous reads with zero failures; compatible image and financial data retained. This does not claim a different business-code release or multi-node failover.
- Both PVC UIDs and bound PV names remained unchanged. API/worker desired/ready replicas are2/2, frontend/relay1/1; Mongo/Redis1/1 were checked again after the interruption.

## Cold-start fixes and final acceptance

The later full sandbox restart exposed Mongo self-identification before CoreDNS resolution. Persistent rs.conf and financial storage were intact. A bounded pre-process DNS-to-own-pod-IP guard avoids entering REMOVED state; no replica-set reconfiguration is used. Actual execution caught/fixed a MongoSH eval syntax issue and expensive5-second shell liveness probes that restarted a healthy process. Startup/liveness now test the listener, while15-second primary readiness remains authoritative.

An actual stop/start of the **same** labelled kind node retained container ID, Node UID and PVC/PV identities. The DNS guard executed for69seconds including shell startup/wait and exited0; Mongo became primary, required apps recovered, and authenticated15/30/15 certification passed. Measured recovery to that certification was231,287ms;45seconds of subsequent observation showed no additional application restart. This is a local cold recovery, not uninterrupted availability or a production SLA.

At2026-12-06T17:04:11UTC a further read-only `verify-existing.js` run again confirmed exact balances, healthy15/30 reconciliation,15 unique receipts, unchanged Bound claims and all expected Deployment replicas. The full workflow refuses completed fixtures and uses versioned report paths so saved evidence cannot be overwritten by financial replay.

## Automated/source verification

Final staged-source backend suite **145/145**, zero failures/skips, **87,628.0734ms**. Earlier144/144 preceded the final probe/eval regression and is retained as historical evidence. Final focused header/manifest/DNS/ownership/replay-guard tests **14/14**, zero failures/skips,5,760.7715ms. Tests observed RED before the new behaviors, including actual runtime failures. Snapshot testing excludes independent unfinished13 files/dependencies. Existing hosted CI already passed131backend/9Redis/14frontend plus full Compose/Chromium; the new Kubernetes checkpoint triggers fresh hosted regression after publication.

Source/security diff and high-confidence secret scan passed. Runtime secret creation uses stdin; private fixture credentials remain ignored under.git, not in reports, commands, images or source. Screenshots were visually inspected. Single-node storage is not backup; default kindnet does not enforce NetworkPolicy. HPA and distributed tracing were evaluated/deferred under the approved resource-conscious design; manual scaling is genuinely verified.

Use [Kubernetes runbook](../kubernetes.md) for exact inspection/access/scale/rollback commands. Cloud/ML remain excluded. Observability source is kept separate and does not count as completed runtime acceptance here. Manual GHCR delivery remains blocked by workflow registration on defaultmain until normal reviewed PR2 merge; no merge or registry publication is claimed.
