# Docker and Docker Compose

This is a local educational topology for fictional INR accounts. MongoDB is a single-node replica set so atomic ledger transactions work; it is not a highly available production deployment. HTTP and development cookies are restricted to the loopback frontend. MongoDB and Redis have no published host ports. API, relay and notification worker share one non-root backend image; the frontend serves built Vite assets through an unprivileged Nginx proxy.

```mermaid
flowchart LR
  browser[Browser: 127.0.0.1:8080] --> frontend[Nginx:8080]
  frontend --> api[API:3000]
  api --> mongo[(Mongo bankRs / named volume)]
  api --> redis[(Redis AOF / named volume)]
  relay[Outbox relay] --> mongo
  relay --> redis
  redis --> worker[Notification worker]
  worker --> mongo
```

## Launch from PowerShell

Run from the repository root with Docker Desktop's Linux engine running. Compose reads the explicitly selected credential-free example; process environment values override its placeholders. Generate the secret once and retain it privately for future recreates; changing it invalidates existing sessions. Do not print it or commit a filled environment file.

```powershell
$env:JWT_SECRET = rtk proxy node -e "process.stdout.write(require('crypto').randomBytes(48).toString('hex'))"
rtk docker compose --env-file docker/compose.env.example config --quiet
rtk docker compose --env-file docker/compose.env.example build
rtk docker compose --env-file docker/compose.env.example up -d --wait
rtk docker compose --env-file docker/compose.env.example ps
```

Open <http://127.0.0.1:8080>. The same origin proxies `/api/` to `api:3000`. To change the web port, set both `BANK_WEB_PORT` and `BANK_APP_ORIGIN` to matching values before starting. Database service discovery uses `mongo:27017`, Redis uses `redis:6379`, and replica-set member identity is always `mongo:27017` inside the project network. Avoid attaching unrelated containers to that network.

Registration, login and account creation work without an issuer. Fictional issuance requires the existing explicit trusted bootstrap against a dedicated empty database. It never reads `.env` or the application URI implicitly. Run once for a new project:

```powershell
$env:FICTIONAL_BOOTSTRAP = 'YES'
$env:FICTIONAL_BOOTSTRAP_URI = 'mongodb://mongo:27017/banking_simulation_v2?replicaSet=bankRs'
# Supply your private fictional issuer password via the process environment.
# It must have at least 12 characters and at most 72 UTF-8 bytes.
$env:FICTIONAL_ISSUER_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host -AsSecureString 'Private fictional issuer password')).Password
$bootstrap = rtk proxy docker compose --env-file docker/compose.env.example exec -T `
  -e FICTIONAL_BOOTSTRAP -e FICTIONAL_BOOTSTRAP_URI -e FICTIONAL_ISSUER_PASSWORD `
  api node scripts/bootstrap-fictional.js
$env:SYSTEM_ACCOUNT_ID = ($bootstrap | ConvertFrom-Json).accountId
rtk docker compose --env-file docker/compose.env.example up -d --wait
```

The bootstrap returns only the issuer account ID and fictional email `issuer@example.test`. Preserve the account ID privately alongside local configuration for future recreates. Existing records cause bootstrap refusal; do not remove them to bypass this safeguard. Login with the fictional issuer to use the admin issuance flow. `docker/compose.env` is an optional Git- and context-excluded private configuration file; if used, consistently pass it as `--env-file` instead of the example. The tracked example contains no passwords.

## Health, persistence and shutdown

Mongo health first checks reachability. The one-shot initializer then checks/initializes `bankRs` and waits for a writable primary without seeding, migrating or deleting records. API startup waits for that successful initializer and healthy Redis. Frontend startup waits for API readiness. This follows [Compose dependency health ordering](https://docs.docker.com/compose/how-tos/startup-order/).

Container IP addresses can change after restart/recreation. Nginx resolves the `api` service continuously through Docker's internal DNS (`127.0.0.11`) using a shared upstream zone and `resolve`; it must not retain the startup address. This uses the supported [Nginx dynamic upstream resolution](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#server). Actual restart acceptance caught stale upstream502 responses before this configuration was added.

Mongo database/configuration and Redis AOF use separate project-scoped named volumes. Redis uses `appendfsync everysec` and `noeviction`: queued data must not be evicted under cache pressure. Mongo outbox intent remains durable independently; Redis AOF can lose the final second during abrupt host failure and workers provide at-least-once processing with durable receipt deduplication. Worker health probes check database/Redis connectivity; a healthy probe alone does not establish completed job delivery. Inspect durable notification receipts and dead-letter state separately.

```powershell
rtk docker compose --env-file docker/compose.env.example logs --tail 100 api relay worker
rtk docker compose --env-file docker/compose.env.example restart api relay worker
rtk docker compose --env-file docker/compose.env.example restart mongo redis
rtk docker compose --env-file docker/compose.env.example ps
rtk docker compose --env-file docker/compose.env.example stop
rtk docker compose --env-file docker/compose.env.example start
```

Normal stop/restart preserves the volumes. `down` without volume flags removes only this project's containers/network and leaves named volumes. Never add `-v`, run prune or remove persistent volumes during normal setup or verification. Stop grace periods permit bounded API/queue/database shutdown. Read-only application root filesystems use bounded writable temporary directories; application processes run as non-root users. Resources are bounded for a laptop. Unhealthy status reports a problem; Docker restart policy does not itself restart a merely unhealthy process.

## Isolated container tests

The separate test image includes Node, MongoDB and Redis executables. Its entrypoint detects the actual installed MongoDB binary version. The existing guarded harness starts its own temporary loopback replica set and Redis processes. No persistent application URI, ports, host socket or application volumes are passed. Tests use a distinct Compose project and ephemeral container filesystem, including real concurrency/reversal financial checks.

```powershell
rtk docker compose --env-file docker/compose.env.example -f compose.test.yaml build
rtk docker compose --env-file docker/compose.env.example -f compose.test.yaml run --rm backend-tests
rtk docker compose --env-file docker/compose.env.example -f compose.test.yaml run --rm backend-tests npm run test:redis
```

For full application acceptance use a unique `--project-name banking-verification-<suffix>` with its own fresh named volumes and a free loopback web port. Do not reuse an existing developer database. Retain synthetic persistence sentinels and volumes across service restarts to prove persistence. This project does not publish images, deploy services or configure CI/CD.

The guarded acceptance runner generates that project, port and ephemeral credentials itself. It exercises HTTP workflows, 100 distinct concurrent debits, competing reversals, notification delivery, reconciliation and service-restart persistence. It stops its own containers afterwards and retains synthetic volumes plus a credential-free report under `.git/banking-verification/`. To repeat (this starts new synthetic containers and may build images):

Browser acceptance uses the installed Microsoft Edge channel, consistent with the existing frontend tests. Set `BANK_BROWSER_CHANNEL` if using another installed Playwright-supported channel; install frontend dependencies before this host-side browser check. No browser profile or personal cookies are reused.

```powershell
$env:BANK_DOCKER_VERIFICATION = 'YES'
rtk proxy node docker/verify-workflows.js
# If the current source images were already rebuilt:
rtk proxy node docker/verify-workflows.js --skip-build
```

## Implementation and evidence

Configuration tests run without a Docker CLI using the declared YAML parser. Both Compose files have passed actual `docker compose config --quiet`; the frontend, API and isolated test images have actually built. The owned Linux image passed the full backend suite (127/127, 105,333.041ms) and real Redis suite (9/9, 13,328.921ms). After the Nginx recovery change, targeted configuration checks passed again (4/4, 107.600ms). Full application/browser/restart acceptance is recorded separately in the dated verification report.

Verified binaries: Node26.14.0, MongoDB8.0.38, service Redis8.12.1 and Nginx1.29.8. The glibc-compatible owned test binary is Redis8.2.12; full Compose acceptance additionally exercises the service Redis8.12.1. API runs as UID1000, frontend as101 and isolated tests as999. The test image explicitly includes `libatomic1` for the copied Node binary and `libjemalloc2` for Redis on its MongoDB Ubuntu base; copied executables require compatible shared libraries as well as the executable itself.

Runtime images are selected from official image metadata and pinned to immutable manifest digests; locked `npm ci --ignore-scripts` installs exclude credentials, host dependencies, Git data and generated artifacts from contexts. Digest changes require rebuilding and re-verifying the application.
