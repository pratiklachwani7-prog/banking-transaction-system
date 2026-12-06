# Milestone 11 design: verified CI and controlled image delivery

Date:2026-12-06. **Status: explicitly approved together with the plan by the user on2026-12-06 (Approve Milestone11 design +plan).** Latest user request extends scope through11 and excludes12/Kubernetes. Earlier scope exclusions are historical. Read with the [implementation plan](../plans/2026-12-06-ci-delivery.md). No repeat gate remains.

## Existing evidence and boundary

Milestones1–9 are published through44382cf. Milestone10 has actual127-test Linux and staged suites,9-test native Redis, and a successful complete Compose/Edge workflow with15 transactions/30 journal rows, restart persistence and six healthy services. Docker publication is completed independently before11 implementation. Reuse existing Dockerfiles, owned fixture helpers and guarded Compose acceptance; no real banking data or existing service URI enters CI.

The repository is public, default branchmain, current work onfeat/banking-milestones-4-11. Live Actions run-list access succeeds (zero runs at inspection); Actions policy inspection returns403 `Resource not accessible by personal access token`. PR creation previously returned the same permission class. These endpoints have different permissions; do not infer write/dispatch/registry access from repository-admin metadata. Do not change tokens, repository policy, branch protection or secrets automatically.

## CI architecture

Use GitHub-hosted Ubuntu24.04 runners with explicit Node26.14.0 for host tooling. Pin every external action to a verified full commit SHA, annotate its reviewed release, and document upgrades. Existing npm lockfiles and immutable Docker base manifests remain authoritative. Triggers: pushes to main and the active feature branch, pull requests, manual dispatch and reusable workflow_call for delivery gating. Concurrency cancels superseded CI, with bounded job timeouts and no continued-on-error gates.

Two main verification jobs keep resource use modest:

1. Frontend: clean locked install, lint, format, typecheck,14 unit/component tests, production build and dependency audit. Cache npm download content by OS/Node/lockfile, never credentials or mutable node_modules. Upload static build/test summaries only.
2. Containers/backend: locked backend developer install for policy tooling, syntax plus an ESLint correctness gate, backend audit, secret scan, Compose quiet validation, application and isolated-test image builds. Run the complete backend suite and real Redis suite in the existing owned test image. Install pinned Playwright dependencies/Chromium on the host and run the guarded complete Compose acceptance with its installed-browser channel. It creates its own random project/credentials/volumes, checks financial concurrency, queue outage/recovery, reconciliation, proxy DNS recovery, restart persistence and browser cookies/mobile layout. Existing full native Edge E2E evidence is retained separately; this job exercises the complete composed application browser path.

No self-hosted runner, Docker socket inside test containers, production environment, paid infrastructure, automatic migrations or deployments. Hosted Docker commands operate only on that ephemeral runner. Fixtures retain their volumes until runner disposal; scripts never delete persistent volumes. Record failure diagnostics under bounded retention without tokens, browser storage, credentials, database dumps or raw traces containing login bodies. Screenshots/credential-free summaries may be uploaded; traces are excluded. Sanitized test output must preserve nonzero exit status.

Backend lint checks correctness rather than changing formatting: CommonJS/Node globals, syntax, unreachable/duplicate/unsafe constructs. Introduce only justified dev dependencies and fix actual findings without unrelated financial refactors. Secret scanning uses a pinned reviewed tool or a deterministic high-confidence repository scanner with explicit adversarial fixture tests; never print matched secret text. Workflow policy tests reject unpinned actions, privileged PR events, accidental write permissions, missing gates/timeouts or failure masking. Validate syntax/semantics with an appropriate workflow linter where available.

## Controlled continuous delivery

A separate manually dispatched delivery workflow reuses the complete verification workflow for the same checked-out commit and depends on its success. Default CI and PR jobs have only contents:read. The publication job alone receives packages:write and contents:read; no long-lived registry password or PAT is added. Use the ephemeral GITHUB_TOKEN for GHCR authentication and never expose it in shell arguments/logs. Restrict publication to this repository and trusted branch refs (main or the explicitly approved feature branch for an initial operator-triggered verification); forks and pull_request events never publish. The manual trigger itself requires normal repository Actions authorization.

Build two application artifacts: backend (also used by relay/worker roles) and frontend. Verification uploads exact application image archives plus SHA256 manifests for the delivery job; publication loads and verifies these artifacts rather than rebuilding different untested source. Publish full commit-SHA tags under ghcr.io/pratiklachwani7-prog/banking-transaction-system-backend and -frontend, with source/revision metadata and registry digest records. Do not publish the test image, credentials, private configuration or developer context. No floating latest tag, overwrite of an existing mismatched immutable release, automatic public package-visibility change or production deployment. SHA tags provide versioned delivery; semantic releases can be added under separate explicit release criteria.

Release documentation records source SHA, verification run, image archive checksums, registry digests and compatibility notes. Rollback selects a previously verified compatible pair of digests, preserves Mongo/Redis volumes, and checks schema/API compatibility plus reconciliation. Old binaries that cannot understand reversal/outbox records are not valid rollback targets. Never automatically restore/delete financial data. Artifact retention is bounded and distinct from backups.

## Acceptance and honest status

Before production workflow implementation: obtain one consolidated approval of this design and its plan, as requested. After implementation: policy regression RED→GREEN, local lint/tests/audits/container acceptance, reviewed diff/secrets, coherent Conventional Commit and verified push. Inspect actual Actions jobs/logs/artifacts for that revision. Resolve ordinary failures and rerun. Attempt manual verified delivery only within the approved gate and available permissions; verify GHCR tags/digests if publication runs.

If the token cannot push workflow files, dispatch, inspect jobs or publish packages, preserve local work and document the exact endpoint/action/error; do not claim hosted success or registry delivery. Distinguish implemented/local acceptance from actual hosted acceptance, and provide precise operator steps. Do not merge or weaken protection to obtain a green run. No Milestone12 work.

References reviewed: [GitHub secure use](https://docs.github.com/en/actions/reference/security/secure-use), [publishing Docker images](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images). These support least privilege, SHA pinning and token-based registry delivery; exact action revisions are resolved and reviewed at implementation.
