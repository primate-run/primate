# Kotlin SDK publication

The Kotlin SDK has the Maven identity `run.primate:kotlin:<version>`. Kotlin
Multiplatform publishes the root metadata and its normal `wasmJs` variant as one
SDK; they must never be versioned or released independently.

## Release inputs

- `-PprimateKotlinVersion=<version>` selects the reviewed Kotlin SDK release
  version (for 0.45, stage `0.7.0` through release task #347). It is independent
  of the `@primate/kotlin` npm adapter's version. Local SDK and consumer builds
  use `0.7.0` too; publication still requires separate approval.
- `PRIMATE_RELEASE_REVISION` is the exact merged monorepo commit recorded in the
  POM SCM tag and release provenance.
- The release script fixes the Central namespace to `run.primate`.
- `PRIMATE_MAVEN_USERNAME` and `PRIMATE_MAVEN_TOKEN` are Central Portal user
  token credentials. The repository endpoint is fixed to Sonatype's Portal
  OSSRH compatibility staging service rather than caller-configurable.
- `PRIMATE_MAVEN_SIGNING_KEY` and `PRIMATE_MAVEN_SIGNING_PASSWORD` provide an
  in-memory OpenPGP key. Store all credentials in the release CI secret store;
  never write them to Gradle properties or the repository.

The default `test` Maven repository is local to `sdk/build/repository` and is
safe for consumer verification. Merely building task #350 does not contact a
publication endpoint.

## Namespace and account prerequisites

Before release execution, a maintainer must separately authorize and confirm:

1. Maven Central account ownership and publishing rights for `run.primate`;
2. namespace verification using the method requested by Central (DNS or the
   approved source-hosting identity);
3. the release CI trusted-publisher or token configuration;
4. the signing key identity, expiry, backup, and rotation owner.

Task #350 does not perform namespace, DNS, account, or publication operations.

Release CI should invoke `release.sh` only from a protected release environment
after approval. The script fails closed unless `PRIMATE_RELEASE_AUTHORIZED=yes`
and every version, revision, credential, and signing input is
present. Ordinary workspace commands never invoke it.

The supported release path is intentionally specific:

1. Gradle's built-in `maven-publish` uploads all signed KMP artifacts to
   `https://ossrh-staging-api.central.sonatype.com/service/local/staging/deploy/maven2/`.
2. From the same CI job and IP, `release.sh` sends the required authenticated
   `POST /manual/upload/defaultRepository/run.primate?publishing_type=user_managed`.
3. An operator inspects validation in the Central Publisher Portal and manually
   releases or drops the deployment. The script does not automatically release.

If Gradle upload or transfer fails, query
`GET /manual/search/repositories?ip=any&profile_id=run.primate` with the same
Bearer credentials, identify the repository key, and call
`DELETE /manual/drop/repository/<key>`. If transfer succeeded, drop the Portal
deployment in the Publisher Portal instead; dropping it in one service does not
drop it in the other. These are the failure-cleanup steps documented by
Sonatype's Portal OSSRH staging API.

## Required release verification

1. Run `generatePomFileForKotlinMultiplatformPublication` and inspect name,
   description, license, developers, SCM URL, exact revision, dependencies, and
   version.
2. Publish every KMP publication to the local `test` repository. Confirm root
   module metadata, POMs, Wasm variant, sources, documentation classifiers,
   checksums, and signatures when signing is enabled.
3. Run the standalone `consumer` build against the local repository. It resolves
   `run.primate:kotlin:<version>` with no `project(":kotlin")` substitution and
   compiles a route using `Request`, `Response`, `Route`, and session data.
4. Build `@primate/kotlin`, run adapter and SDK tests, run ktlint, and execute the
   production fixture on Node, Bun, and Deno.
5. Build an application for production and inspect its server bundle: Kotlin's
   `.wasm`, `.import-object.mjs`, and `.js-builtins.mjs` are staged; no Gradle,
   JDK, unpublished workspace path, or unintended runtime import remains.
6. Verify the POM points to canonical Repopack source
   `ssh://git@repopack.com/primate` and that the exact revision is present there.
7. Compare all versions with #347, attach the exact revision and CI provenance,
   stage Maven first, publish npm only after Maven consumer resolution succeeds,
   and release both only after explicit release authorization.

If any staged artifact fails consumer verification, drop the staging repository;
do not reuse a released version.
