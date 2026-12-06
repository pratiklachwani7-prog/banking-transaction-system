# Continuous integration and controlled delivery

Milestone11 design/plan were explicitly approved on2026-12-06. Implementation/local acceptance pass, and actual [hosted run47609376734](https://github.com/pratiklachwani7-prog/banking-transaction-system/actions/runs/47609376734) succeeded for3fadb3a:131 backend,9 Redis,14 frontend, syntax/correctness/policy/secret/audit gates, image builds and complete Compose/Chromium acceptance. [Hosted evidence](verification/2026-12-06-hosted-ci.md) records exact results and artifact identities. Initial delivery dispatch currently returns404 because the workflow is absent from default branchmain; normal review/merge of [draftPR2](https://github.com/pratiklachwani7-prog/banking-transaction-system/pull/2) is required before registration. No GHCR publication, production deployment or Kubernetes is claimed by this CI/CD milestone.

## What runs

`.github/workflows/ci.yml` runs on main/active-feature pushes, PRs, manual dispatch and reusable calls. Ubuntu24.04 jobs use Node26.14.0. Frontend gates are locked install, lint/format/type/unit/build and audit. Platform gates are backend syntax/correctness lint, workflow policy, high-confidence secret scan, audit, both Compose validations, locked image builds, complete owned backend/Redis suites and guarded Compose/browser/outage/restart acceptance. Any command failure fails its job. The platform script is `scripts/ci/run-platform.js`.

The existing temporary replica-set/Redis helpers remain authoritative; no application `.env`, existing database, host Docker socket mount or developer data volume is used by tests. Browser acceptance uses installed Edge locally; CI installs the lockfile-matched Playwright Chromium and selects `BANK_BROWSER_CHANNEL=chromium`. Its synthetic app fixture creates private random credentials, stops only its own generated project, and retains volumes until hosted-runner disposal. A job timeout bounds abnormal interruption; the ephemeral runner is discarded, not reused as an application server.

Backend `npm run lint` is an ESLint correctness gate on CommonJS production/scripts code. It checks undefined/unreachable/duplicate/unsafe constructs without a repository-wide formatting rewrite. `npm run check` also parses tests. `npm run check:ci` enforces action pinning/permissions and scans tracked plus nonignored new repository files for high-confidence private keys, GitHub/AWS token patterns and credential-bearing database URLs. Scanner findings contain file/line/rule only. This conservative scanner does not establish the absence of every possible password or encoded secret; ignored local credentials remain excluded from Git/build/artifacts, and exposed credentials require revocation.

## Trust, cache and artifacts

Default jobs have contents:read and checkout credential persistence disabled. No pull_request_target, repository secret inheritance, deploy credentials or registry write permission exists in CI. Every external action is pinned to a full verified official-repository commit; reviewed refs: checkout/setup-node v6, upload-artifact v7.0.2 and download-artifact v8.0.2. Resolve/update pins deliberately and rerun workflow lint, policy, local and hosted acceptance; moving tags are insufficient. actionlint1.7.12 was downloaded from its official release and its Windows archive SHA256 matched the published checksum before local use.

npm caches contain downloaded package content keyed by OS/runtime/lockfile, not node_modules, tokens or application state. The three-day frontend artifact contains static build files. Credential-free Compose JSON/screenshots are retained three days, including on failures when available. Browser traces/storage/login bodies and database dumps are excluded. Exact tested application image archives plus SHA256SUMS are retained one day. Explicit hidden-artifact inclusion covers only selected `.ci-artifacts`/`.git/banking-verification` files, not arbitrary Git/config data. Caches improve speed; artifacts are deliberate run outputs and neither are backups.

## Controlled image delivery

`.github/workflows/delivery.yml` is manual only. It accepts this repository and main or the approved feature branch, invokes the same complete reusable verification, then permits only the publication job packages:write. It authenticates with the short-lived GITHUB_TOKEN through stdin and publishes no PAT or new secret. The script `scripts/ci/publish-images.js` independently revalidates event/repository/ref/SHA/identity, checks the downloaded archive checksum, loads the exact tested images and verifies their revision labels.

Two images serve four application roles: backend is reused by API/relay/worker commands, frontend is static Nginx. Images publish as:

```
ghcr.io/pratiklachwani7-prog/banking-transaction-system-backend:sha-<full40characterCommit>
ghcr.io/pratiklachwani7-prog/banking-transaction-system-frontend:sha-<full40characterCommit>
```

No test image, local credential, latest tag, automatic visibility change or cloud deployment is published. A preexisting SHA tag is reused only when its manifest config matches the tested local image; mismatches fail rather than overwrite history. The publication summary records registry digests. GitHub branch write permission, Actions dispatch/read access and package permissions are separate capabilities; an administrator-looking repository metadata response is not proof that a token has all of them.

## Commands and hosted evidence

Local PowerShell, repository root (install locked Backend/Frontend dependencies first):

```powershell
rtk proxy node --test Backend/test/ci-policy.test.js
rtk proxy node scripts/ci/workflow-policy.js
rtk proxy node scripts/ci/scan-secrets.js
rtk proxy node scripts/ci/run-platform.js
rtk proxy gh run list --repo pratiklachwani7-prog/banking-transaction-system --branch feat/banking-milestones-4-11
rtk proxy gh run view <run-id> --repo pratiklachwani7-prog/banking-transaction-system
```

The platform command requires the running Linux Docker daemon and installed local Edge; it builds/executes actual containers and produces ignored `.ci-artifacts` image archives. In hosted CI the same command selects installed Chromium. Local uncommitted builds are not release candidates; hosted publication binds images to the actual checked-out GitHub commit.

After pushing, inspect the run for the exact commit. Use its failed-job logs to diagnose and rerun after a reviewed fix. Do not infer hosted green from a local result. To publish after verified implementation and normal repository authorization:

```powershell
rtk proxy gh workflow run delivery.yml --repo pratiklachwani7-prog/banking-transaction-system --ref feat/banking-milestones-4-11
rtk proxy gh run list --repo pratiklachwani7-prog/banking-transaction-system --workflow delivery.yml
rtk proxy docker manifest inspect ghcr.io/pratiklachwani7-prog/banking-transaction-system-backend:sha-<commit>
```

If workflow files/dispatch/token scope are rejected, do not change security settings automatically. Record the exact failed action and endpoint, preserve the local commit, and ask the operator to push/dispatch using an appropriately authorized session or the normal GitHub UI. A newly introduced workflow_dispatch workflow must first exist on default branchmain before its initial manual registration; supplying a feature ref alone does not bypass that requirement. Review/merge the workflow-bearing PR normally, then dispatch and inspect actual publication. No force-push, default-branch change or automatic merge is needed. The [hosted evidence](verification/2026-12-06-hosted-ci.md) records exact current results; the [earlier dated verification](verification/2026-12-06-milestones-1-11.md) preserves the historical blocker.

## Release and rollback procedure

1. Select an exact reviewed source commit; require successful verification for that SHA. Manually dispatch delivery on the trusted ref, inspect all verification/publication jobs, and record both image digests, source SHA, run URL and archive checksum.
2. Before any future separately authorized deployment, review release notes and database/API compatibility. Configure private runtime secrets, TLS, least-privilege database access and verified backup/restore externally. Image availability is not deployment.
3. For a rollback, select a previously verified compatible backend/frontend digest pair and check its ability to interpret all current version2/reversal/outbox records. A pre-reversal/outbox binary is not automatically compatible. Preserve volumes and never use application rollback as data deletion/restoration.
4. Under explicit deployment approval, switch only compatible images, observe readiness and verify read-only reconciliation/notifications. Stop if compatibility or financial health is uncertain; perform no automatic repair/migration/index dropping. GHCR tags/digests and archived manifests establish identity; they do not replace a rehearsed recovery plan.

References: [GitHub secure use](https://docs.github.com/en/actions/reference/security/secure-use), [reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows), [container publication](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images).
