# Observability hosted verification — 2026-12-06

## Initial checkpoint

Source revision: `0ab205a3c9f7ebd5400a9a9545de46762ee81766`.

The actual hosted [push run 47680181151](https://github.com/pratiklachwani7-prog/banking-transaction-system/actions/runs/47680181151) and [manual run 47680186895](https://github.com/pratiklachwani7-prog/banking-transaction-system/actions/runs/47680186895) both finished with **failure** in the platform job. Their frontend jobs passed. No full Compose acceptance or verified application-image publication is claimed for these runs.

Detailed evidence retrieved from the first run:

| Gate | Actual result |
| --- | --- |
| Frontend | 14 tests across 5 files passed in 2.13 s; lint, formatting, typecheck, production build and dependency audit passed. |
| Backend source gates | Syntax verified for 90 JavaScript files; lint, workflow policy, secrets scan and dependency audit passed. |
| Linux container backend tests | **183 passed**, 0 failed or skipped; **45,213.889819 ms**. |
| Linux real Redis/BullMQ integration | **9 passed**, 0 failed or skipped; **10,562.058034 ms**. |
| Host Docker proxy acceptance | **2 passed, 1 failed**, 0 skipped; **4,105.94409 ms**. Redaction/injection and classified startup failure passed. The live upstream/graceful-stop test failed its readiness assertion at `Backend/test/proxy/privacy.test.js:34:180`. |
| Full Compose/Chromium/outage/restart acceptance | **Not reached**, because the preceding proxy gate failed. |
| Tested image archive | Upload skipped because the platform gate failed. |

The successful Linux Redis suite supplies fresh actual Redis evidence for this source revision; it does not erase the separately documented interrupted Windows attempts. The first run's complete credential-masked GitHub log is retained locally under ignored `.git/observability-hosted-47680181151.log`. This report includes only source revisions, safe test summaries and public run links, without fixture credentials or request data.

## Failure investigation

The fixture helper created temporary directories with `fs.mkdtempSync`, whose POSIX directory mode is owner-only. GitHub's runner owns that directory, while the test container runs as UID 101. Consequently the container cannot traverse the bind-mounted fixture directory to read its Nginx configuration on Linux. Windows bind mounts did not reproduce that permission behavior. The classified-invalid-configuration case also needed an explicit readability preflight so unreadable configuration could not satisfy its expected exit-1 assertion accidentally.

A test-only correction and fresh hosted rerun are required before claiming the complete platform gate. No production behavior change is implied by this fixture diagnosis. Follow-up results will be recorded separately below once actually observed.

## Fixture correction and local verification

The fixture helper now explicitly sets only its newly owned fictional directories to `0755` and configuration files to `0644`. Both Nginx startup paths first execute `test -r` as container UID 101; unreadable configuration exits **97**, whereas the intentional invalid directive must still produce actual Nginx exit **1**. This prevents a permissions error from satisfying the invalid-directive assertion.

A POSIX permission regression was added before the helper change and executed inside a cached, network-disabled Node container with only the test file mounted read-only. **RED:** its directory assertion failed with permission bits `0` instead of required `5`; three Docker-dependent tests were intentionally skipped. **GREEN:** the final version passed its directory and file permission assertions (**1 passed, 3 intentionally skipped**, 260.523703 ms). This fourth test runs on POSIX and is skipped on Windows.

The full opt-in Windows host Docker suite was then rerun against the cached owned frontend image with pulls disabled. It passed **3 actual Docker tests**, with only the POSIX permission check skipped (**8,631.062 ms**). This included the newly explicit UID-101 readability preflights, actual invalid-directive exit **1**, redaction/injection checks, real upstream **502**, and graceful stop exit **0**. Scoped diff checks passed. No production application or image behavior changed. A subsequent complete hosted Linux run is still required to establish all four proxy tests and the downstream full Compose workflow together.
