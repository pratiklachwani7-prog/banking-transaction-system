# Dependency security review — 2026-12-05

## Baseline and remediation

The reproduced baseline `npm audit --json` reported four affected production packages: three high and one critical. These are package-level totals; some packages contained several individual advisories. No `npm audit fix --force` was used.

| Dependency | Relationship | Baseline | Installed remediation | Applicability |
| --- | --- | --- | --- | --- |
| body-parser | Transitive through Express | 2.3.0; high | 2.4.0 through Express 5.3.0 | Reachable: JSON body parsing precedes authentication. Compressed requests with trailing data could crash the process. |
| proxy-addr | Transitive through Express | 2.0.7; critical | 2.0.8 | Vulnerable code installed, but its advisory requires a particular IPv6 trust-subnet configuration. This application does not enable `trust proxy` or use IP-based financial authorization. |
| mongoose | Direct production | 9.9.2; high | 9.13.2 | Database operations are reachable. The specific projection/discriminator/virtual/filter exploit paths require untrusted query, projection or schema input; the API now uses validated scalar inputs and server-selected fields. Upgrade removes reliance on those usage assumptions. |
| nodemailer | Direct production | 9.0.5; high | 10.6.3 | Previously reachable from registration/login and transfer notifications. Strict email syntax reduces parser exposure, but SMTP parsing and other provider interaction remain relevant whenever mail is used. Core financial and auth paths now defer notifications; the patched module remains for future notification work. |

The Express/Mongoose updates stay within their existing major versions. Dependency floors were raised to the installed patched release lines and the lockfile records actual versions. Nodemailer 9 has no version satisfying all reported advisory fixes. Its 10.x change was reviewed deliberately: the documented breaking change requires Node 20 or newer and introduces dual CommonJS/ES module builds. The app continues to use supported CommonJS `require`, `createTransport`, and `sendMail`. `engines.node >=20.19.0` covers Mongoose 9's stricter runtime requirement; verification uses Node 26.13.0. This is a runtime floor change, not a new service or architecture.

## Primary-source evidence

- [body-parser maintainer advisory GHSA-27r3-jxmh-p828](https://github.com/expressjs/body-parser/security/advisories/GHSA-27r3-jxmh-p828): compressed-body trailing data; fixed 2.4.0. Rejecting compressed requests with `inflate: false` is an additional possible mitigation if compression is unnecessary.
- [proxy-addr maintainer advisory GHSA-jqcg-44mw-7w3h](https://github.com/jshttp/proxy-addr/security/advisories/GHSA-jqcg-44mw-7w3h): malformed IPv4-mapped IPv6 trust prefixes; fixed 2.0.8. Any future proxy deployment must explicitly review trusted hops/subnets.
- Mongoose advisories reported by npm: [connection sanitization](https://github.com/Automattic/mongoose/security/advisories/GHSA-gg4r-jv3p-qx3c), [discriminator inherited properties](https://github.com/Automattic/mongoose/security/advisories/GHSA-wr5m-5jph-8m96), [hydration/prototype paths](https://github.com/Automattic/mongoose/security/advisories/GHSA-8332-j7wj-wjw4), [virtual prototype pollution](https://github.com/Automattic/mongoose/security/advisories/GHSA-6972-9mcm-vhwj), [internal operator sanitization](https://github.com/Automattic/mongoose/security/advisories/GHSA-25v4-hrwm-qj9f), [projection disclosure](https://github.com/Automattic/mongoose/security/advisories/GHSA-xfcm-rmv3-crmq). The latest affected range in the baseline report ends before 9.12.2; 9.13.2 exceeds all reported fixes.
- Nodemailer reports covered recipient parsing, URL/file restrictions, DNS/TLS caching, SMTP parsing and DKIM complexity. Representative [maintainer recipient-parser advisory](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-8c8m-p3m8-cjg8) fixes a remaining parser issue in 10.1.4. [Maintainer changelog](https://github.com/nodemailer/nodemailer/blob/master/CHANGELOG.md) and [v10 release](https://github.com/nodemailer/nodemailer/releases/tag/v10.0.0) document the runtime/build change and later fixes through 10.6.3.

## Verification and limits

- `npm update --ignore-scripts`: updated compatible ranges first; only Nodemailer remained vulnerable.
- `npm install nodemailer@^10.6.3 --ignore-scripts`: explicit reviewed major upgrade; zero advisories reported by installation.
- Offline CommonJS smoke: `createTransport({ streamTransport: true, buffer: true })` and `sendMail` produced the expected recipient envelope and message buffer. Fictional `example.test` addresses only; no SMTP connection or external messages.
- Fresh `npm audit --json` and `npm audit --omit=dev --json`: zero known vulnerabilities after remediation (see final verification report for complete application regression results).
- No known dependency advisories remain in this audit snapshot. Audit cleanliness does not establish production readiness or rule out unknown vulnerabilities. Real SMTP delivery, multi-node database failover, Internet-facing abuse controls and deployment configuration are outside this backend milestone's verification.

Re-run both audit commands when changing dependencies and before a release. Investigate newly reported advisories against actual application reachability and rerun the isolated integration suite after remediation.
