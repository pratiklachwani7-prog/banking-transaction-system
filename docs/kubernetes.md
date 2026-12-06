# Local Kubernetes banking lab

Milestone12 uses the approved local orchestration design, the existing financial API and plain Kustomize manifests. Implementation and actual namespace/apply/readiness/financial/scaling/pod/PVC/rolling/cold-restart acceptance passed; final staged regression145/145 and focused infrastructure14/14 passed. See [consolidated Kubernetes evidence](verification/2026-12-06-kubernetes.md). Cluster discovery verified one separately named kind cluster `banking-lab`, private kubeconfig `.git/kubernetes/kubeconfig`, context `kind-banking-lab`, Kubernetes1.36.4 and a ready local-path provisioner. A ready provisioner alone does not prove our PVCs are bound or retained correctly.

No Docker Desktop Kubernetes activation, system PATH changes, administrator installation, global context switch, paid infrastructure or public deployment is required. The previous Compose path remains supported. This is one local node, not redundant financial infrastructure or a disaster-recovery system. Latest scope permits local Kubernetes/observability; cloud and AI/ML deployment remain excluded.

The actual separately owned cluster was created with checksum-verified kind0.33.0 at `.tools/bin/kind.exe`, one control-plane node, loopback API address and pinned node image1.36.4@sha256:099e049362a1526b2db71494e1947aae99bd16290d7c895f2b7ea312e3cbfaed. Recorded creation command (do not rerun against an already existing lab):

```powershell
rtk proxy .tools/bin/kind.exe create cluster --name banking-lab --config .git/kubernetes/kind.yaml --kubeconfig .git/kubernetes/kubeconfig --wait 120s
```

The runtime report preserves the generated private configuration and verified binary checksum. Global kube contexts remained unchanged. Cluster/control-plane readiness establishes connectivity only; application deployment, financial behavior and storage retention require the separate checks below.

## Architecture and resource ownership

```mermaid
flowchart LR
  Browser[Loopback port-forward18080] --> Frontend[frontend Deployment / Service8080]
  Frontend --> API[api Service3000 /2 API pods]
  API --> Mongo[(mongo-0 / bankRs / retained PVC)]
  API --> Redis[(redis Service / redis-0 / retained AOF PVC)]
  Relay[relay Deployment /1 pod] --> Mongo
  Relay --> Redis
  Redis --> Worker[worker Deployment /2 pods]
  Worker --> Mongo
  Init[mongo-init bounded Job] --> Mongo
```

`k8s/base/` declares Namespace, seven dedicated tokenless service accounts, nonsecret ConfigMaps, five private Services, four Deployments, two StatefulSets, retained storage and the bounded initializer Job. Every resource carries `app.kubernetes.io/part-of=banking-simulation`; role selectors use `app.kubernetes.io/name`. The base namespace is `banking-lab`. Caller helpers must positively validate the owned context, node/namespace labels and any private overlay before mutation. Namespace separation alone is not a network-security boundary.

| Role | Workload/replicas | Requests → limits |
| --- | --- | --- |
| API | Deployment2 |Each100m/128Mi →500m/384Mi |
| Notification worker | Deployment2 |Each100m/128Mi →500m/384Mi |
| Outbox relay | Deployment1 |100m/128Mi →500m/256Mi |
| Frontend/Nginx | Deployment1 |25m/32Mi →250m/128Mi |
| MongoDB | StatefulSet1 |250m/256Mi →1500m/1Gi |
| Redis | StatefulSet1 |100m/64Mi →500m/256Mi |

Resource requests influence scheduling; limits bound consumption but do not establish available host memory or production capacity. Discovery observed little free Windows memory despite Docker's7.667GiB cap. Recheck real disk/memory before image pulls, browser/load and monitoring; stage work rather than running heavy Compose/Kubernetes tests simultaneously. Never prune retained data or close user applications to make space.

## Networking and financial data

Frontend and API use stable ClusterIP Services, with loopback-only access through `kubectl port-forward`. The Kubernetes Nginx ConfigMap proxies `http://api:3000`; Docker's127.0.0.11 resolver is intentionally absent. Pod IPs may change while the API Service address remains stable. The root financial runner requires actual `X-Bank-Instance` UUID observations from at least two API pods, using fresh connections; replica count alone is not load-balancing evidence. The UUID is deployment-supplied via Downward API, disabled by default outside this environment, and conveys no account/session details.

Mongo's governing headless Service publishes not-ready addresses so `mongo-0.mongo:27017` resolves before primary election. The separate `mongo-init` Job uses `mongosh --nodb`, bounded connect/selection timeouts and a240-second deadline. It checks or initializes only `bankRs`, waits for a writable primary, and refuses unexpected state/reconfiguration. It never creates users, issues funds, converts legacy data, drops indexes or repairs records. Startup waits on the real Mongo/Redis dependency probe; the financial service still uses atomic Mongo sessions, integer paise, scoped keys and paired immutable journal entries.

Redis has a governing `redis-headless` identity Service and a separate stable `redis` ClusterIP for clients. AOF uses `appendfsync everysec`, maxmemory128MB and `noeviction`; Mongo outbox intent remains authoritative for notification recovery. Redis is never a ledger/balance store. API replicas share JWT configuration and one Redis key prefix so auth admission remains shared; worker replicas retain durable event/recipient deduplication.

Mongo1Gi and Redis256Mi PVCs use `banking-retain`, provisioner `rancher.io/local-path`, `WaitForFirstConsumer` and PV reclaim policy `Retain`. Both StatefulSets explicitly retain claims when scaled or deleted. The verification runner must inspect actual Bound claims, PV policies, volume identities and sentinel persistence after pod replacement. Retention is not a backup; kind stores local-path data inside the retained node container. Deleting a cluster/node can destroy that underlying storage and is not an authorized persistence test or cleanup action.

## Configuration, secrets and probes

`bank-config` contains only nonsecret runtime values, including private service URIs, `APP_ORIGIN=http://127.0.0.1:18080`, shared Redis prefix and initially empty `SYSTEM_ACCOUNT_ID`. API reads `JWT_SECRET` from the runtime-created `bank-secrets` Secret. No Secret object/value is committed. The caller creates secrets through stdin only for a positively owned new namespace and preserves existing secret values on resume; never print a resolved Secret/configuration or pass passwords as process arguments. Later metrics credentials remain separate operational configuration.

Ordinary registration/account creation work with zero balances. The trusted fictional issuer is created only through the explicit opted-in bootstrap Job/helper against the fresh empty lab database; it must refuse an occupied database. After bootstrap, patch the returned nonsecret system-account ID into `bank-config` and roll the affected API deployment so environment reads refresh. Do not delete records to rerun bootstrap. See [bootstrap safeguards](bootstrap.md); the native CLI is not permission to connect tests to another database.

API readiness uses database-aware `/api/health`; liveness checks its listener, so a database outage does not automatically cause a restart storm. Frontend uses static HTTP probes and an initial bounded API-ready check. Mongo startup/liveness check reachability while readiness requires the correct writable primary. Redis uses ping. Relay/worker readiness checks real dependencies, while liveness checks their process; queue progress is established separately by receipts/operational metrics. A healthy probe is not completed delivery or healthy reconciliation.

Application containers run without root, drop all capabilities, disallow privilege escalation, use RuntimeDefault seccomp, read-only roots and bounded writable tmp volumes. API/worker/relay termination grace is30seconds, exceeding the existing drain deadline. Rolling Deployments use maxUnavailable0/maxSurge1,3-second minimum readiness and three retained revisions. Mongo/Redis run as numeric uid999 with fsGroup-backed writable data volumes; actual mounted permissions must pass runtime acceptance. No application pod mounts an API token or requests Kubernetes privileges. NetworkPolicy enforcement is not claimed on kind's default CNI.

## Explicit-context commands

From the repository root in PowerShell, use the private context on every call. These commands inspect the lab and render configuration without changing the user's current context:

```powershell
$env:BANK_KUBECONFIG = (Resolve-Path '.git/kubernetes/kubeconfig').Path
$env:BANK_KUBE_CONTEXT = 'kind-banking-lab'
$env:BANK_NAMESPACE = 'banking-verification-1796533643097-c76222'
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT get nodes
rtk kubectl kustomize k8s/base
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT -n $env:BANK_NAMESPACE get deploy,sts,pods,svc,pvc
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT get pv -o wide
```

The base's local image tags are development placeholders. Root startup loads reviewed versioned images into this owned kind cluster and renders a private Kustomize image override before apply. Do not point workloads at an unverified/stale local tag or pull a hypothetical GHCR image; manual registry delivery remains default-branch dependent. The guarded root launch/verification helper owns secret creation, image loading, bootstrap and apply; its exact executed command and source/image revisions belong in the dated runtime report. Merely rendering the base is not deployment acceptance.

For a prepared positively owned lab, validate/apply its reviewed private overlay and wait for initializer/workloads through the guarded helper. The following commands then provide local access and operational demonstrations:

```powershell
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT -n $env:BANK_NAMESPACE port-forward --address 127.0.0.1 service/frontend 52395:8080
# In another terminal, with the same explicit private context:
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT -n $env:BANK_NAMESPACE scale deployment/api deployment/worker --replicas=3
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT -n $env:BANK_NAMESPACE rollout status deployment/api --timeout=240s
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT -n $env:BANK_NAMESPACE rollout status deployment/worker --timeout=240s
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT -n $env:BANK_NAMESPACE scale deployment/api deployment/worker --replicas=2
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT -n $env:BANK_NAMESPACE rollout history deployment/api
rtk kubectl --kubeconfig $env:BANK_KUBECONFIG --context $env:BANK_KUBE_CONTEXT -n $env:BANK_NAMESPACE rollout undo deployment/api
```

Undo only a known compatible prior image/config revision that understands current reversal/outbox records; do not use rollback as data repair. Actual acceptance must verify continued health/reconciliation/receipt uniqueness and which revision became ready, not just command exit. HPA is evaluated but initially deferred: one memory-constrained node and serialized financial contention do not justify a claim of automatic capacity scaling. Manual replica/service recovery is the verified target; metrics-server/HPA needs separately evidenced signals and headroom.

To stop lab application processes while preserving cluster/PVC/PV data, close only the owned port-forward and scale the named application Deployments to0, then the named Mongo/Redis StatefulSets to0. Restart by restoring database replicas1 and application replicas2/2/1/1, waiting for primary/readiness and rechecking reconciliation. Never delete namespace, PVC, PV, cluster/node or unrelated resources during ordinary setup, testing or cleanup. The initializer Job need not reseed/reconfigure an already writable bankRs.

## Verification and troubleshooting

Static acceptance observed failing tests before files existed, then passed namespace/role/secret/probe/security/resource/storage/discovery checks. An additional governing-Service regression first failed for Redis and then passed after separating its headless identity from the client ClusterIP. Pure workflow input tests reject foreign/non-loopback origins, credential URLs, weak passwords and artifact paths outside the private Git directory. `kubectl kustomize k8s/base` renders successfully. These do not substitute for root's actual cluster/API/browser acceptance.

The exported `scripts/k8s/workflows.js` function verifies actual synthetic auth/accounts/funding, replay,100 distinct debits (10 committed/90 insufficient), competing reversals (1/1), ten identical requests with one effect, exact statements, lifecycle and15 deduplicated receipts. It samples actual API UIDs and tests cookie-session customer/admin browser paths at desktop/mobile sizes. It performs no cluster mutation or database reset. Its returned `summary` is credential-free; `runtime` stays in caller memory and deliberately throws on JSON serialization to prevent accidentally reporting tokens/passwords. Root infrastructure drills separately verify scaling, pod recovery, rolling updates/undo and persistence.

Use `kubectl describe` and role logs/events for pending/readiness failures, preserving secret redaction. Pending PVCs require actual provisioner/StorageClass scheduling diagnosis; do not delete retained claims to retry. A failed Mongo primary probe may be initialization/DNS rather than missing data. A frontend502 can be a Service endpoint/readiness problem while a static UI probe is healthy. Record actual failure/recovery timings; never convert test durations into throughput or availability guarantees.

References: [StatefulSet network/storage identity](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/), [Services](https://kubernetes.io/docs/concepts/services-networking/service/), [Kustomize](https://kubernetes.io/docs/tasks/manage-kubernetes-objects/kustomization/), [probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/), [kind quick start](https://kind.sigs.k8s.io/docs/user/quick-start/).

## Resume the retained verified fixture

Do not repeat bootstrap or the completed financial workload. Existing fixture access is http://127.0.0.1:52395 after the port-forward above; APP_ORIGIN already matches. Use the following read-only certification command:

```powershell
rtk proxy node scripts/k8s/verify-existing.js --namespace=banking-verification-1796533643097-c76222
```

For an intentionally new isolated fixture, set BANK_K8S_VERIFICATION=YES and run scripts/k8s/deploy.js, then scripts/k8s/verify.js with its newly generated namespace. The full verifier refuses completed fixture metadata and versions report paths. It never resets the database to repeat tests. Use the private state only through these helpers; do not print it.

The [cold-restart report](verification/2026-12-06-kubernetes-resume.md) documents why self-DNS must resolve before mongod reads retained identity, why expensive shell liveness was replaced by TCP process checks, and why primary readiness remains separate. Two retained PVCs and exact balances/15transactions/30journals/15receipts survived the same-node stop/start without reconfiguration. A node/cluster deletion is not a persistence test and remains excluded.
