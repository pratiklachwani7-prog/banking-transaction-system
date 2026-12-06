# Redis controls and durable notification workers

MongoDB is the authority for financial transactions, immutable journal entries, audit records, outbox intent and delivered in-app notifications. Redis supports shared authentication limits and one BullMQ queue; balances and financial history are not cached. A cache would introduce invalidation and stale-balance risks without measured benefit.

## Delivery and recovery

Financial writes insert one minimal outbox event in their existing MongoDB transaction. An event contains stable internal transaction/account-owner identifiers and the operation type, never credentials, arbitrary request bodies or private administrative reasons. Same-key financial replay returns the original transaction without another outbox effect. A rollback also removes the outbox insert.

The relay atomically leases due events and publishes a stable `financial-<transaction-id>` job identity. It records dispatch separately from completion, periodically revisits dispatched intent, and backs off failed publication. Losing Redis queue state therefore does not remove the MongoDB intent. Lease expiry recovers interrupted relays. Dispatch attempts are bounded, with terminal failure visible to system inspection.

The worker uses a MongoDB transaction and a unique `(eventId, recipient)` index to insert one notification per ordinary-account owner and mark the event completed. Delivery is **at least once**, with idempotent durable consumer effects. BullMQ retries, lock expiry and replacement workers can execute the handler again. Neither successful retry nor notification delivery creates another financial transaction. No SMTP, external delivery or exactly-once external guarantee is implemented.

Queue jobs default to five attempts with exponential backoff and jitter. Completed jobs are retained for up to one day/10,000 jobs; failed jobs for seven days/10,000 jobs. Durable outbox state remains the recovery authority after queue retention expires. Exhausted processing records a terminal failure instead of retrying indefinitely. The owner notification routes and bounded system job inspection use backend authorization.

## Runtime configuration

| Variable | Meaning |
| --- | --- |
| `MONGODB_URI` | Runtime MongoDB replica-set URI; required for relay and worker. Never used by disposable tests. |
| `REDIS_URL` | Server-only Redis connection string, required for configured rate limits and workers. |
| `REDIS_KEY_PREFIX` | Shared safe queue/limiter namespace; defaults to `bank`. |
| `AUTH_RATE_LIMIT_MODE` | `redis` or `disabled`; production defaults to `redis`, other environments to `disabled`. |
| `AUTH_RATE_LIMIT_SECRET` | Private HMAC key of at least 32 bytes; falls back to `JWT_SECRET`. |
| `AUTH_RATE_LIMIT_MAX` | Requests per IP and normalized identity window; defaults to 10. |
| `AUTH_RATE_LIMIT_WINDOW_MS` | Window length, default 60,000 milliseconds. |

Authentication limits use one Redis Lua operation to increment both HMAC-hashed IP and identity keys with expiry. Raw IP/email values are absent from keys. Exceeded limits return HTTP 429 with `Retry-After`; unavailable configured Redis returns HTTP 503. Startup fails if configured enforcement cannot initialize. This policy is separate from financial writes, whose notification intent can commit while Redis is unavailable.

Producer connections bound each command with limited per-command retries, a two-second deadline and no offline command queue. Connection attempts continue with a delay capped at five seconds, so a long-lived API/relay recovers when Redis returns without restarting the application. Worker connections allow reconnecting blocking operations. Queue/worker errors log stable codes rather than raw connection errors containing credentials. SIGINT/SIGTERM stop new work and close components, Redis and MongoDB within a bounded shutdown. Configure Redis with `noeviction`; production-like local Compose also persists Redis data. This single-node educational topology is not high availability.

From `Backend`, start the relay with `rtk npm run worker:relay` and the consumer with `rtk npm run worker:notifications`, supplying runtime configuration through the process environment. Use the Docker runbook for the complete isolated Compose topology.

## Disposable acceptance tests

Run `rtk npm run test:redis` from `Backend`. The helper accepts no existing Redis URL. It starts either a trusted local executable (`REDIS_TEST_BINARY`) or an official versioned Redis image (default `redis:8.12.1-alpine@sha256:87c61606a75b9881ae72965b6c1e3a6d676294877cad108035812c34b06b7434`) on Docker. The Docker fallback creates its own labelled network and container, publishes only a random loopback port, uses bounded resources and tmpfs instead of persistent volumes, and verifies ownership labels before stopping/removing its own resources. It never flushes an existing database or deletes persistent volumes. `REDIS_TEST_IMAGE` can select another official versioned Redis tag or digest for this owned fixture.

The tests also start the existing owned disposable MongoDB replica set. They exercise actual concurrent Lua limits/expiry/unavailability; stable BullMQ publication and duplicate processing; recovery after loss of only the fixture's queue; temporary retries and terminal failure; a failure after Mongo commit but before queue acknowledgement; and abandoned worker-lock recovery. Mock limiter tests cover configuration/response boundaries separately and are not substitutes for runtime acceptance.

The exact Redis image above was actually pulled successfully from Docker Hub. On 2026-12-06, fresh `rtk npm run test:redis` passed **9/9 tests**, with zero failures/skips, in **15,148.0499 ms**, using Docker Redis and the owned real MongoDB replica set. The concurrent limiter case admitted exactly 3 of 20 simultaneous requests and rejected 17 with 429 before expiry. Worker recovery cases preserved two recipient notifications for one synthetic two-owner event. Actual application-mounted login returned 401 for an unknown synthetic identity, 429 when limited and 503 when the configured connection was unavailable; actual unavailable-store setup also rejected with a sanitized code. Label-filtered `docker ps -a` and `docker network ls` were empty after fixture cleanup. No existing database, Redis instance or persistent volume was modified by these tests.

An additional real stop/recreate regression exposed a producer connection that permanently ended after three reconnect attempts: seven tests passed and the new recovery test failed. After changing connection recovery to continue with bounded delays, the eight-test suite passed in 15,822.5923 ms; the final nine-test run above also passed. The outage test stops only the positively labelled fixture, recreates it on its own loopback port without persistent data, verifies unavailable authentication, then requires the existing producer/limiter and relay to recover. A Queue error handler also prevents raw connection addresses from appearing in queue error logs. Actual application-mounted notification/job authorization tests passed 2/2 in 3,874.0569 ms; startup boundary tests passed 5/5 in 1,592.6478 ms.

Linux test-image acceptance initially exposed a separate fixture startup race: connecting immediately after native process spawn could reject before Redis listened. The helper now polls readiness for at most 15 seconds, closes failed probe connections, detects early child exit, and makes owned cleanup idempotent. On 2026-12-06, `rtk proxy docker compose -p bank-redis-native-verification -f compose.test.yaml run --rm backend-tests npm run test:redis` then passed **9/9**, zero failed/skipped, in **13,328.921154 ms**, running native Redis/MongoDB as the test image's non-root user. The actual native stop/relaunch recovery and final unavailable-endpoint cleanup passed. The temporary Compose network was positively checked for its project label and removed with `down` without volume deletion.

This component evidence covers queue recovery and idempotent notifications. The milestone verification report separately records financial-service integration, HTTP authorization, complete regression results and complete Compose workflow/persistence acceptance.

Official compatibility references: [Redis official image tags](https://hub.docker.com/_/redis), [BullMQ Redis compatibility](https://docs.bullmq.io/guide/redis-tm-compatibility/), and [Redis BullMQ integration](https://redis.io/docs/latest/integrate/bullmq/).
