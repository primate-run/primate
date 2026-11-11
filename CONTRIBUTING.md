## Licensing

In contributing to Primate, you agree that your contributions will be licensed
under its MIT license.

## Intro

Primate is the universal web framework. To that end, it supports a multitude
of frontends, backends, runtimes and databases.

All packages under the `@primate` namespace are officially supported.

## Setup

* Join our Discord server at https://primate.run/chat to coordinate development
* Install a reviewed Flog 0.1.x release compatible with the `devEngines` range
  in the root `package.json` through the [official installer][flog-installer].
  For example, the current verified patch is installed with
  `curl -fsSL https://flog.run/install | FLOG_VERSION=0.1.8 sh`. The installer
  requires an exact release and verifies it against its published SHA-256.
  Record the exact patch used when reporting reproducible verification.
* Run `flog install` in the repository root. It only installs the exact graph
  in the committed lock. After deliberately editing manifests, reconcile the
  lock with `flog lock` before installing.

## Development cycle

Run `flog run build` in the root directory to build the packages. To test the
packages and the example apps under `apps` run `flog run test`.

You can also run the same command for individual packages in their respective
directories.

To test apps individually run `flog run test` in their respective directories.

Review compatible dependency updates with
`flog upgrade -r --dry-run --json`, then run `flog upgrade -r` to apply them.
Range-crossing updates require a real terminal and explicit confirmation with
`flog upgrade -r --latest`.

When preparing a package for publication, update its existing
`packages/<name>/CHANGELOG.md` with the **intended package version**, release
date and verified user-facing changes (including maintenance fixes). Packages
without a changelog do not need a placeholder; do not invent release notes.
After versions are staged, use the release checklist in [RELEASE.md](RELEASE.md)
to check the selected packages against a successful Flog publish dry run and
verify the website changelog page. An explicitly documented metadata-only
publication may use the check's named, reasoned exception.

[flog-installer]: https://flog.run/docs/installer

## Coding style

* One class / object / type for file, unless the supporting code is only used
once.

## Package layout

Packages maintain a separation of private and public code.

Private code should be scoped to the package only and imported within the
package with a hash (`#`) import defined in `package.json`'s `imports` field.
In particular, packages should not use relative imports as these break easily.

Public code represents the API surface and should contain individual files
reexporting private code and no meaningful code. Typically:

`export { default } from "#IMPORT_NAME";`
