# Package changelog

This changelog tracks application-facing changes to the `primate` package.
Version headings are npm package versions. The 0.44.0 package version aligned
with the Primate 0.44 framework release, whose linked notes also cover other
packages in that release set.

## 0.44.0 (2026-11-01)

[Primate 0.44 release notes](https://primate.run/blog/primate-044)

- Added `primate update`, a read-only command that reports whether an
  application is current and lists upgrade steps when a newer release exists.
- Production builds now validate route declarations before creating their
  output, including the requirement that body schemas declare a content type.
- Store fields can use portable integer sequences.
- Client navigation entries can carry private state.
- Application aliases now resolve in configuration and migration builds.
