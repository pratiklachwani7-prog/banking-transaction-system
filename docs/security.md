# Security boundaries

This is a fictional banking simulation. Functional verification does not establish production readiness.

## Authentication and account authorization

Public registration accepts only email, name and password; it cannot grant `systemUser`. Email is normalized and uniquely indexed. Passwords are hashed with bcrypt, never returned, and registration requires at least 12 characters with a 72 UTF-8 byte maximum to avoid bcrypt truncation. Existing password hashes are preserved. Public account creation assigns the authenticated owner and zero balance; incoming ownership, role and balance fields are ignored.

Sessions use HS256 JWTs with a three-day expiry and a random identifier. Middleware pins the algorithm, requires valid issued-at and expiry claims with a maximum three-day lifetime, rejects future-issued tokens, checks revocation, and fetches the current user on every authenticated request. Deleted users cannot retain access. Explicit bearer authorization takes precedence over cookies, including malformed bearer headers. The persisted `systemUser` role controls issuance and administrative reconciliation; public routes cannot change it.

Session cookies use `HttpOnly`, `SameSite=Strict`, a bounded lifetime and `Secure` in production. Cookie-authenticated state changes reject a mismatching `Origin` or cross-site Fetch Metadata. Configure `APP_ORIGIN` to the exact public origin when using a reverse proxy; forwarded host/protocol headers are not trusted automatically. Same-site applications must not place untrusted content on sibling hosts. Tokens are also returned for API clients: store them securely and do not log them. Logout clears the cookie and idempotently blacklists a valid token; absent/expired/invalid sessions can safely log out. Blacklist TTL cleanup uses the maximum session lifetime.

Account lists and balances are owner-scoped. Inaccessible account IDs return 404. Malformed IDs return 400. Legacy financial data returns 409 without conversion. Balances are integer `balancePaise` values with explicit INR currency. Request JSON is capped at 16 KiB and unexpected errors return sanitized responses. Registration duplicate-email errors return 422, and login failures share one message.

Authentication and issuance no longer send email. Notifications and reliable delivery require a separately designed outbox. No email service is initialized while loading the application or tests.

## Operational limitations

`node server.js` validates a JWT secret of at least 32 bytes, a MongoDB URI and the HTTP port before connecting or exposing HTTP. Use a cryptographically random secret, not a repeated or memorable string. Startup awaits the database connection and all model/index initialization; any failure prevents listening and returns a sanitized failure with exit code 1. Initialization creates required indexes but does not automatically remove obsolete indexes or migrate records. Financial operations separately reject incompatible financial indexes. Configuration tests inject connection/index/listen functions and never read `.env` or connect to an existing database. Direct database writes are a privileged trust boundary: they can bypass password save hashing, application authorization and journal hooks and must be restricted by database roles.

Deploy only after separate operational hardening: TLS, secret management and rotation, login/registration rate limiting, abuse controls, monitoring, backup/restore rehearsal and database least-privilege roles. Current JWTs are bearer credentials; theft permits access until expiry or revocation. Revocation is checked at request admission; an already-authorized in-flight request is not cancelled by logout. MFA, password reset, account recovery and server-managed refresh sessions are deferred. Ledger application hooks protect supported Mongoose paths; raw privileged database access must be controlled operationally.

Dependency advisory applicability and remediation are recorded in [security-advisories.md](security-advisories.md).

## Financial history and audit

Owned history rechecks ownership on each request. Detail access requires ownership of either participating account and validates paired evidence in a snapshot. Customer projections exclude actor documents, keys/fingerprints and private audit reasons. Cursor signatures use a purpose-separated HMAC key, constant-time comparison, bounded decoding and caller/account/filter binding; they never replace authorization. Statements cap complete relevant opening/movement history and reject incompatible evidence. CSV uses quoted controlled fields and formula-prefix defense. Financial reads disable caching.

Only persisted system users can read administrative monitoring/audit routes. Audit events reject application updates/deletes/replacements/bulk mutations; event creation shares the financial session and unique event identity. A privileged coordinated database rewrite can bypass these safeguards, so this is consistency evidence rather than cryptographic nonrepudiation. [GitHub investigation](github-contributions.md) confirms account association without exposing tokens or changing identity/configuration.

Lifecycle commands re-fetch current identity/role, require owner or explicit administrative route, forbid system-account changes and reject unknown fields. Financial balances/owner/kind/currency cannot be settings. Closure requires active ordinary account and exactly zero balance; frozen accounts cannot be closed without unfreezing. Conditional revision/state/balance writes share a transaction with immutable audit, so concurrent transfer/freeze/closure produces a safe serial outcome. Same-key replay is checked after authorization and before stale-state validation. No command endpoints or admin secrets are granted through customer-controlled role values.

Full ordinary-transfer reversal is a narrow persisted-system-role exception, never relaxed ordinary debit authorization. Requests cannot override original/inverted financial values. Original actor/journal evidence, active ordinary accounts, funds and safe bounds are checked before a new compensation. Scoped fingerprints/replay plus unique original-reference index preserve concurrency safety. Commit-time system audit is immutable and reconciled in the same bounded snapshot. Reasons are private; original financial records are never mutated/deleted.
