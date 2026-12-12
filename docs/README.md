# Atlas docs

The planning docs, DECISIONS, the engineering and operations notes, the MCP test log and the question bank live in the private Transit-Atlas/Atlas-Internal repo (CIV-4572), at the same paths they had here. Its `docs/README.md` is their index. This index lists what stays in this repo.

| Doc | When to open it |
|---|---|
| [Security policy](../SECURITY.md) | Open when someone reports a security problem. |
| [Terms of service](legal/TERMS.md) | Open when a question touches the public site's legal terms; the /terms page is built from this file, so edit it here. |
| [Privacy policy](legal/PRIVACY.md) | Open when a question touches privacy, analytics or stored data; the /privacy page is built from this file, so edit it here. |
| [Feature flags](FEATURE_FLAGS.md) | Open when you add, change or check a flag, or need Live's current status. |
| [Agency exceptions](data/AGENCY_EXCEPTIONS.md) | Open to see every fix Atlas applies to one agency or route (generated; `npm run build:agency-exceptions`). |
| [Experiments](../EXPERIMENTS.md) | Open before you repeat an experiment, to see what was tried or validated but not enabled. |
| [Changelog](../CHANGELOG.md) | Open when you check what changed in a release since 3.0.0. |
| [Changelog archive](../CHANGELOG_ARCHIVE.md) | Open when you check a release before 3.0.0; never edit it. |

Also at the repo root: [README](../README.md), the product pitch.
