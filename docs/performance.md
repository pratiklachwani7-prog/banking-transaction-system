# Isolated banking performance harness

## Current evidence and status

The dependency-free Node benchmark harness is implemented. Its three automated tests pass: exact percentile/outcome accounting, bounded-option/external-target rejection, and an **8-request real HTTP smoke test** using its own MongoDB replica set and separate application process. The smoke committed the expected two transfers, observed no negative ordinary account, and reconciled the resulting financial state. This is functional harness verification, **not** the requested full benchmark or an optimization result.

Full baseline/after measurements are deliberately pending the root session's completed backend/frontend acceptance and a quiet comparison window. No throughput, p95 improvement or capacity claim is made from test duration or this document's existence.

## Architecture and safety

```mermaid
flowchart LR
  Runner[Node load generator] -->|owned random loopback port| API[Separate Express process]
  API --> DB[Owned disposable MongoDB replica set]
  Runner -->|private IPC| Resources[CPU / RSS / fixture / reconciliation evidence]
```

`Backend/benchmark/run.js` forks `server.js`. The child starts only the existing guarded temporary replica-set helper, creates two fictional users and four accounts (two funded ordinary accounts, one empty ordinary account, one issuance account), and seeds real financial transfers through the production service. It generates its JWT secret internally. The generator receives its temporary credential over process IPC; credentials, server URI and request bodies do not enter JSON artifacts. No `.env` is loaded or application database URI accepted. Redis/queue/rate-limit connection environment is removed from the child so benchmarking cannot accidentally touch an existing store.

The runner accepts only bounded clients, duration, seed count, warm-up count or internal test request count. It rejects target/URI options and validates the child-owned `127.0.0.1` endpoint. Each run is capped at 20,000 measured requests; full CLI runs have at most three client scenarios and three repetitions. HTTP calls time out after ten seconds; outstanding financial work is drained for up to 65 seconds before integrity certification. The child always closes its listener and owned database on normal completion; failure cleanup terminates the owned child, never unrelated services.

MongoDB remains authoritative. Conditional balances, key claims, paired journal, immutable audit and reconciliation are not removed or bypassed. Post-load reconciliation uses the service's supported bounded 50,000-row ceiling, sufficient for the maximum synthetic workload. This does not increase the public reconciliation endpoint's default cap or claim production capacity beyond it.

## Workload and measurements

The repeating measured workload is 25% balance reads, 25% indexed outgoing history (limit25), 25% empty account history and 25% uniquely keyed alternating one-paise transfers. Both funded accounts start with ample fictional funds; unexpected insufficient-funds responses are still recorded honestly. Warm-up traffic has separate keys and is excluded from the measured transaction-count delta and request latency sample.

Each report records:

- Node/platform/architecture, CPU model/logical CPUs/RAM, installed Express/Mongoose and actual MongoDB versions, replica/storage/financial concern configuration and Mongo connection-pool settings.
- Git revision and a SHA-256 fingerprint of current backend source, so working-tree changes are distinguishable from HEAD alone.
- Dataset seed/account/user counts, concurrency/duration/warm-up/request options and UTC recording time.
- Attempted RPS, 2xx success, acknowledged newly committed financial responses, expected business conflicts, other4xx, 5xx, malformed-response and transport errors, plus status/code distribution.
- Mean/min/max and nearest-rank p50/p95/p99 latency in milliseconds, including failed-request latency. Empty samples are null. `pN` selects sorted sample index `ceil(N*count)-1`; no interpolation is implied.
- Per-route latency/outcomes and average response bytes, preventing a high combined RPS from hiding slow transfers or errors.
- Backend-process user/system CPU deltas, one-core-equivalent CPU percentage (can exceed100% for multiple cores), and sampled peak RSS. The interval includes control IPC/final financial drain and excludes reconciliation; MongoDB CPU and load-generator CPU are **not** included.
- Actual newly committed database transaction count/throughput, equality with acknowledged201 financial effects, no-negative-account count and full reconciliation findings/counts. Unknown acknowledgements are not silently reclassified as successful replies.
- Representative unhinted outgoing-history and chronological administrative execution plans: returned rows, examined keys/documents and winning-plan stage names. Production frontend JS/CSS raw/gzip build sizes are included if `Frontend/dist/assets` exists; these are not measured browser loading times.
- A separate pre-measurement empty-history HTTP query profile counts actual transaction-collection `find` calls and empty reversal lookups, without storing query values or changing results. The temporary counter wrapper is restored before load; its sample is not included in latency/throughput. This provides round-trip evidence for the proposed empty-page optimization in addition to noisy latency comparisons.

This is a closed-loop, single-machine, single-node synthetic workload. Client saturation, warm caches, concurrent host activity, anti-virus/background work and transaction retry contention affect results. It does not establish real-user latency, multi-node failover, maximum production throughput or a statistically conclusive improvement.

## Commands

Run from `Backend` with the installed local MongoDB test binary available. No dependency installation is needed for this harness beyond the existing backend lockfile.

```powershell
rtk proxy node --test test/benchmark.test.js
rtk proxy node benchmark/run.js --clients=1,10,25 --duration-ms=3000 --seed-transfers=200 --repetitions=2 --label=baseline --output=baseline.json
```

The optional output filename is constrained to a plain JSON name under `Backend/benchmark/results/`; arbitrary output paths are rejected. Raw reports contain no token, secret or database URI. Preserve comparable result JSON for the reviewed milestone; avoid committing unrelated/noisy generated output. The command exits nonzero if reconciliation, ordinary balance or acknowledged-versus-committed financial checks fail, while retaining written diagnostic results.

For after measurements, use the identical clients/duration/seed/repetition settings in a similarly quiet environment and label/output `after`. Record exact source changes and hashes. Do not call repeated baseline runs an optimization or omit unsuccessful results.

Official mechanisms: [Node HTTP](https://nodejs.org/api/http.html), [process CPU/resource APIs](https://nodejs.org/api/process.html#processcpuusagepreviousvalue), and [MongoDB explain results](https://www.mongodb.com/docs/manual/reference/explain-results/). Benchmark infrastructure is `Backend/benchmark/{run,server,statistics}.js`; acceptance tests are `Backend/test/benchmark.test.js`.

## Actual before/after — 2026-12-05

Measured six baseline and six after runs: clients1/10/25, two repetitions each,1500ms admission duration,100 seeded transfers and12 warm-up requests. Requests already admitted drain before elapsed time ends. Docker builds/Redis tests were held during this window. The baseline source predates the empty-page optimization; each artifact records actual source fingerprint.

| Clients | Baseline RPS | After RPS | Baseline p95 ms | After p95 ms |
| --- | --- | --- | --- | --- |
| 1 | 110.87 | 124.43 | 25.58 | 20.99 |
| 10 | 107.14 | 127.75 | 445.34 | 309.96 |
| 25 | 59.13 | 54.84 | 1657.76 | 1754.43 |

These are arithmetic means of the two per-run RPS/p95 values, not pooled percentiles or a significance claim. Contention and host variation dominate higher-concurrency tails. All12 runs reconciled healthy, had zero negative ordinary balances, zero server/transport errors, and matched acknowledged financial effects to committed transactions.

A separately profiled empty-history request reduced actual transaction collection find calls from2 to1 and empty reversal lookups from1 to0 in every corresponding run. The response remains37 bytes. A new regression first failed1!==0, then all12 history and3 harness tests passed after an early return from views only for empty rows. Upstream ownership/legacy checks, query indexes, financial transactions and audit remain intact. This deterministic round-trip reduction is the accepted result; short synthetic latency samples do not prove production capacity.

Raw evidence: [baseline](../Backend/benchmark/results/baseline.json) and [after](../Backend/benchmark/results/after.json). Browser loading timing was not measured; built asset sizes are reported separately. No caching, pool tuning or financial safety relaxation was introduced.
