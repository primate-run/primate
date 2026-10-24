## Licensing

In contributing to Primate, you agree that your contributions will be licensed
under its MIT license.

## Intro

Primate is the universal web framework. To that end, it supports a multitude
of frontends, backends, runtimes and databases.

All packages under the `@primate` namespace are officially supported.

## Setup

* Join our Discord server at https://primate.run/chat to coordinate development
* Install Flog 0.1.0, the exact version declared in the root `package.json`,
  through the [official installer][flog-installer]:
  `curl -fsSL https://flog.run/install | FLOG_VERSION=0.1.0 sh`. The installer
  verifies the selected official release against its published SHA-256.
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
