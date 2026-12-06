# Milestone 13 monitoring tools verification — 2026-12-06

## Scope and isolation

This checkpoint records actual image acquisition and actual Prometheus tooling checks. It does not establish Kubernetes scraping, Grafana startup, dashboard queries, runtime alert detection, or image publication; those require the separate integrated runtime acceptance report.

Only the three immutable references already present in `k8s/monitoring/resources.yaml` were requested, with `docker pull --platform linux/amd64`. No image pruning, volume deletion, Kubernetes apply/import, application build, or financial workflow was performed for these checks. The acquisition helper checks C: free space against the approved 3 GiB floor before and after each pull; the initial 8 GiB continuation target was met.

The four promtool invocations each used a uniquely named, labelled `docker run --rm` fixture, network `none`, read-only root filesystem, UID/GID `65534:65534`, 128 MiB memory, one CPU, 64 PIDs, dropped capabilities and `no-new-privileges`. Tracked configuration was mounted read-only. Temporary directories were tmpfs, including `/prometheus`, avoiding persistent image volumes. A clearly fictional temporary bearer-token file satisfied config file validation; it was not a runtime credential. The final query for containers bearing `com.banking.monitoring-fixture` returned no containers.

## Actual promtool results

Checked at `2026-12-06T17:15:00.750Z` using the pinned Prometheus image below. Every command exited **0**:

| Command (container paths) | Actual result | Elapsed |
| --- | --- | --- |
| `promtool --version` | 3.16.0; linux/amd64 | 2,424 ms |
| `promtool check config /etc/prometheus/prometheus.yml` | Valid syntax; one rule file; 12 rules | 1,256 ms |
| `promtool check rules /work/alerts.yml /work/drill/alerts.yml` | 12 normal rules and 4 drill rules valid | 1,113 ms |
| `promtool test rules /work/alerts.test.yml` | SUCCESS; all five tracked scenarios | 1,568 ms |

Actual tool build: revision `e2e28adeee2c5883d000fc82aca6008cfbf7e96d`, build date `20261105-15:13:16`, Go `go1.27.3`, tags `netgo,builtinassets`. No rule change was required. Rule fixtures are synthetic test series, not captured runtime metrics.

SHA-256 of the files actually checked:

| File | SHA-256 |
| --- | --- |
| `k8s/monitoring/prometheus.yml` | `10ba4090e60b2cfe3f36cfeca36a1bfcf969a53612f6afc905d216453530d588` |
| `k8s/monitoring/alerts.yml` | `23a06af32fb2f546fa24d3ba98787bd970d705c4aba8e1746121e43098ad2993` |
| `k8s/monitoring/drill/alerts.yml` | `842f80322f60fa2b25a582f400b4a6b4953ecacc7c6c670eb3825c15e397c9a0` |
| `k8s/monitoring/alerts.test.yml` | `72f8db06e92e5f01a4e2dde5f13e71f11a8ab8a75e6512b5019f5b3a9e0b74e4` |

Local untracked raw evidence is retained in `.git/monitoring-tools-result.json`; it contains exact stdout, stderr, statuses and timings. Scratch execution scripts are `.git/check-monitoring-tools.js` and `.git/pull-monitoring-tools.js`.

## Image acquisition

The preflight measured **11,117,150,208 bytes free on C:**; the acquisition helper then recorded **11,110,522,880 bytes** immediately before its first pull at `2026-12-06T17:13:04.952Z`. It completed all three pulls at `2026-12-06T17:19:41.129Z` with **9,817,964,544 bytes** (approximately 9.14 GiB) free, above the 3 GiB floor.

| Tracked immutable reference | Acquisition |
| --- | --- |
| `prom/prometheus:v3.16.0@sha256:e04987641b57704f408e31f6373ba4138ecf27cb4a165d24aabb6c38fddd0f06` | Pulled and inspected as linux/amd64; 389,354,260 bytes; C: free immediately after pull 11,108,540,416 bytes |
| `grafana/grafana:13.3.2@sha256:81556409ba48b2b922e0adb69a2511337d8ba7578f11962eefa6149a2d815101` | Pulled and inspected as linux/amd64; 2,025,785,793 bytes; C: free immediately after pull 9,819,426,816 bytes |
| `registry.k8s.io/kube-state-metrics/kube-state-metrics:v2.20.0@sha256:42cfe3723a5f058171c627537fb57a3ea0f26e4380fa18555a95cb1a1b4cfc5b` | Pulled and inspected as linux/amd64; 86,090,504 bytes; C: free immediately after pull 9,817,964,544 bytes |

For each image, the inspected content ID exactly matches the SHA-256 in the immutable reference. The retained repository digest is the same digest under its respective repository name (without the tag). Final raw acquisition evidence is `.git/monitoring-images.json`, containing exact references, IDs, platform, sizes, repository digests and disk observations. All three aliases and their image content were retained. No prior image or persistent volume was removed.

## Existing-fixture upgrade tooling

`scripts/k8s/monitoring.js` implements the additive monitoring upgrade without invoking the Milestone 12 deployment/bootstrap/workflow runner. Its three new guard tests first failed because the helper was absent, then passed after implementation; the combined monitoring provisioning and existing Kubernetes guard selection passed **10/10**.

The helper requires `BANK_K8S_VERIFICATION=YES` and an explicit existing `--namespace=banking-verification-...`. A call without mutation flags performs cluster reads and returns only a credential-free render summary. It checks the private context/kubeconfig, owned namespace annotation, completed retained financial fixture, matching existing `SYSTEM_ACCOUNT_ID` and loopback origin, matching existing runtime credentials, node readiness/pressure and existing bounded application replica counts. Missing/mismatched credentials stop the upgrade; the helper never rotates them. It never renders or applies Secrets, Namespace, StorageClass, StatefulSets or Jobs. It preserves bank identity and replica counts while applying the additive overlay; existing MongoDB/Redis persistent objects are excluded.

Optional `--build --import --apply` builds both current application images explicitly for `linux/amd64`, labels/tags them with the source fingerprint (including Docker proxy inputs), verifies that source has remained stable, and inspects the actual platform/content IDs. It imports one image archive at a time with Docker's explicit platform export, reserving space for both archive and unpacked node content above the approved disk floor. Only its own uniquely generated temporary archive is removed. Apply revalidates fixture ownership/credentials, performs an API-server dry run, applies the overlay subset and waits for application and monitoring Deployments. Private state retains previous financial evidence and credentials; current image references are recorded after successful readiness. No financial request or issuer bootstrap occurs.

For controlled programmatic use, `forwards(namespace)` returns temporary frontend/Prometheus/Grafana loopback origins and an awaited `close()` method; existing credentials remain in ignored private state. A forward alone does not verify monitoring runtime behavior. The overall runtime report records scrape/dashboard/alert acceptance separately.

Example PowerShell launch for the guarded helper (set the existing owned namespace explicitly):

```powershell
$env:BANK_K8S_VERIFICATION='YES'
node scripts/k8s/monitoring.js --namespace=banking-verification-1796533643097-c76222
# Mutation flags are separate and explicit; do not run the financial bootstrap runner.
node scripts/k8s/monitoring.js --namespace=banking-verification-1796533643097-c76222 --build --import --apply
```
