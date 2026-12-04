# Learning Backlog

This backlog records topics introduced by the project. It does not claim mastery.

## Priority now

1. **Database transactions and MongoDB replica sets** — why multi-document transfers require a transaction-capable deployment, and what atomicity guarantees it provides.
2. **Race conditions and concurrency control** — why checking a balance before writing is unsafe under concurrent requests; compare conditional updates and optimistic concurrency.
3. **Idempotency** — how a client-generated key makes retries safe, including duplicate and mismatched-payload cases.
4. **Financial money representation** — why floating-point JavaScript numbers are unsuitable for currency and how integer minor units avoid rounding errors.
5. **Double-entry ledger design** — debit/credit pairing, immutable entries, transaction linkage, and auditability.
6. **Authentication boundary security** — JWT cookie flags, bearer tokens, token revocation, authorization versus authentication, and least privilege.
7. **Automated API testing** — unit, integration, and concurrency tests, including controlled database fixtures.

## Deferred until justified

- Redis and distributed locks.
- Background queues and outbox patterns.
- Docker, CI/CD, Kubernetes, cloud deployment, observability, and performance benchmarking.
- Fraud features, model evaluation, and MLOps.
