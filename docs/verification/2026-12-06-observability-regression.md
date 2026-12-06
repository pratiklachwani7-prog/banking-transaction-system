# Observability integration source regression — 2026-12-06

Fresh Windows host verification of the integrated Milestone 13 source completed successfully. Commands ran sequentially to limit contention with the retained kind workload. Backend tests used the repository's owned disposable MongoDB replica-set helper, which does not load `.env` or accept an application database URI. No existing financial fixtures, indexes, persistent volumes, or Kubernetes resources were modified by this regression run.

## Results

| Working directory | Command | Actual result | Command duration |
| --- | --- | --- | --- |
| `Backend` | `npm test` | 183 passed; 0 failed, skipped, or cancelled. Node test duration 96,759.7979 ms. | 107.211 s |
| `Backend` | `npm run check` | Syntax verified for 90 JavaScript files. | 4.944 s |
| `Backend` | `npm run lint` | Passed. | 3.522 s |
| `Backend` | `npm run check:ci` | Workflow policy and secrets checks passed. | 0.791 s |
| `Backend` | `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities in the audited production dependency graph. | 7.572 s |
| `Frontend` | `npm test` | 14 tests passed across 5 files; Vitest duration 10.69 s. | 14.267 s |
| `Frontend` | `npm run lint` | Passed. | 11.614 s |
| `Frontend` | `npm run typecheck` | Passed. | 4.015 s |
| `Frontend` | `npm run build` | TypeScript and Vite production build passed; 35 modules transformed. | 4.028 s |
| `Frontend` | `npm audit --audit-level=high` | 0 vulnerabilities in the audited frontend dependency graph. | 10.803 s |

All ten commands exited 0. These audit results describe the dependencies and advisory responses at verification time; they do not establish permanent absence of vulnerabilities. Raw local command outputs and durations are retained under ignored `.git/regression-*.log` and `.git/integrated-regression-results.json`.

The outer commands used `rtk proxy powershell -NoProfile -File ...`; the PowerShell script invoked native `npm.cmd` sequentially. Direct `rtk proxy node` calls had previously stalled before spawning Node during concurrent RTK activity; invoking Node or npm inside the outer PowerShell wrapper completed normally.

## Compose restart assertion compatibility

The API now emits the safe structured `api_stopped` lifecycle event. The Compose verifier still expected the retired `Banking simulation server stopped` text, which would reject a healthy restart. `docker/verify-workflows.js` now parses JSON records from Compose-prefixed lines and requires all three successful `info` events: `api_stopped`, `relay_stopped`, and `worker_stopped`.

A focused regression was added before the verifier change. RED: 4 existing container configuration tests passed and the new lifecycle test failed because the assertion helper did not exist. GREEN: all 5 tests passed. The regression accepts valid structured stop records and rejects legacy API text, error-level stop records, and malformed JSON. It is also included in the successful 183-test backend run. This is a verification-script compatibility change; financial behavior and container topology are unchanged.

## Actual isolated proxy acceptance

The separate opt-in host suite ran against the cached `aster-ledger-frontend:local` image with `--pull=never`, mounting the exact current proxy helper/configuration sources read-only. Actual Docker acceptance passed **3/3, 0 skipped**, in **4,169.9007 ms**:

- Raw URI/query/header/cookie/account/IP sentinels, shell/AWK injection text, and JSON-like prefixes were replaced with fixed safe categories. Only complete validated access records passed.
- Invalid Nginx configuration retained classified error severity and actual process exit code **1**, without exposing the raw configuration.
- A real failed upstream request produced safe status **502** and a classified upstream error. Actual container stop forwarded graceful shutdown and retained exit code **0**.

An additional RED case proved that an 80-digit duration previously passed the access schema; the filter now validates a maximum duration field length of 12 characters and a maximum value of 86,400 seconds. The final three-test run includes this case. Unsafe image selection (`redis:8`) was rejected before any Docker invocation. JavaScript parsing of the proxy test and CI runner passed, and scoped whitespace/diff checks passed.

Proxy fixtures used only temporary owned containers with no network, read-only roots, restricted resources, and temporary storage. No images were pulled or built for these tests. The cached image supplied the existing Nginx binary; this acceptance alone does not verify a newly rebuilt frontend image.

## Scope and remaining runtime evidence

This report establishes fresh source regression, build, dependency audit, verification-script compatibility, and isolated proxy acceptance. It does **not** claim a new complete Compose application run, rebuilt image acceptance, retained-kind monitoring acceptance, or fresh real Redis integration suite. Those require their separate runtime reports and explicit results. No Compose application stack was started or rebuilt in this regression run to avoid competing with the kind workload.

## Real Redis verification checkpoint

A fresh `Backend` `npm run test:redis` attempt overlapped large kind image imports and did not complete. Its cached official Redis image digest was inspected before launch. The owned test process was interrupted after **186.367 seconds** after checking its exact PID, parent PID, and test-file command. The test runner reported one failed test file, **0 passing tests**, and exit **1** (runner duration 182,050.0447 ms). This is an unsuccessful verification attempt; no Redis acceptance claim follows from it. Output is retained locally in `.git/regression-backend-real-redis.log`.

A subsequent diagnostic with no process isolation and a 60-second test timeout was stopped when the resource hold arrived. It produced no test diagnostics and exited **1**. Its exact owned Node command and parent were checked before interruption. No owned Redis container remained. A visible Windows MongoDB process lacked an inspectable command line or proven fixture parent and was therefore left untouched. The resource contention explanation remains a hypothesis until a bounded streaming rerun after image imports completes. No production source was changed during this investigation.

Read-only workflow review confirmed that CI retains read-only default permissions, SHA-pinned actions, bounded timeouts, and manually gated delivery. The new host proxy suite follows image builds and the real Redis suite, uses the built owned local frontend tag with pulls disabled, and precedes full Compose acceptance. Backend production and test images install the locked new metrics dependency through `npm ci`; the proxy host tests require no Docker socket inside the backend test container. No new helper or dependency incompatibility was identified by this review. The previously recorded successful workflow policy/secrets checks remain the actual automated policy evidence.
