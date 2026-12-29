# Security policy

Cyclops is experimental. The browser, its native bindings and the TLS implementation have not had an independent security audit. Keep valuable credentials and sensitive data out of test sessions.

## Reporting a vulnerability

If a page can read another site's data, escape its sandbox, access local files, or make an agent perform an unintended action, treat the details as sensitive.

[Report a vulnerability privately](https://github.com/jimnguyendev/cyclops/security/advisories/new) through GitHub. Keep technical details out of public issues, pull requests and discussions.

In the private report, include the following when available.

- The Cyclops version or commit, OS and architecture.
- The command or integration you used, including relevant sandbox and network settings.
- A small local example with synthetic data, the behavior you expected, what happened and who could be affected.

Redact cookies, keys, signed URLs, profile data and personal information from logs and recordings. Test only systems you own or have permission to test. Please coordinate disclosure privately while the report is investigated.

## Versions and mitigations

Report issues on any version and note whether you can reproduce them on the [latest release](https://github.com/jimnguyendev/cyclops/releases/latest) or current main branch. Older versions have no guaranteed backports.

Read the [security guide](docs/security.md) for sandbox limits, browser profiles, network restrictions and DevTools access.
