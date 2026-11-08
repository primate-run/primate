import type { FileRef } from "@rcompat/fs";
import error from "@rcompat/error";
import is from "@rcompat/is";
import plist from "#ios/plist";
import type { Info, Platform } from "#ios/plist";
import signing from "#ios/signing";
import type { Signing } from "#ios/signing";
import source from "#ios/swift";
import tools from "#ios/tools";

export type Init = {
  build: FileRef;
  cache: FileRef;
  scratch: FileRef;
  platform: Platform;
  id: string;
  name: string;
  info?: Info;
  resources?: FileRef;
  signing?: Signing;
};

const executable_name = "host";
const encoder = new TextEncoder();

function unsigned() {
  return error.template`a device build needs a device to sign for`;
}

const errors = error.coded({ unsigned });

// The host source changes rarely but builds take seconds, so the compiled
// binary is cached per platform outside the build output, which is wiped on
// every build.
async function fingerprint(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));

  return [...new Uint8Array(bytes)]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

function sdk_name(platform: Platform) {
  return platform === "simulator" ? "iphonesimulator" : "iphoneos";
}

async function compile({ directory, platform }: {
  directory: FileRef;
  platform: Platform;
}) {
  const sdk = await tools.run("xcrun", [
    "--sdk", sdk_name(platform), "--show-sdk-path",
  ]);
  const architecture = platform === "device" || process.arch === "arm64"
    ? "arm64"
    : "x86_64";
  const suffix = platform === "simulator" ? "-simulator" : "";

  await tools.run("xcrun", [
    "swiftc",
    "-sdk", sdk,
    "-target", `${architecture}-apple-ios16.0${suffix}`,
    "-parse-as-library",
    "-O",
    "-o", directory.join(executable_name).path,
    directory.join("main.swift").path,
  ]);
}

async function cached({ cache, platform }: {
  cache: FileRef;
  platform: Platform;
}) {
  const directory = cache.join(await fingerprint(`${platform}:${source}`));
  const executable = directory.join(executable_name);

  if (await executable.exists()) {
    return executable;
  }

  await directory.createDirectory();
  await directory.join("main.swift").write(source);
  await compile({ directory, platform });

  return executable;
}

function file_name(name: string) {
  return name.replace(/[^A-Za-z0-9._-]+/g, "-");
}

/**
 * Writes the host as an app bundle: the compiled Swift host, an Info.plist and,
 * for an offline app, the static export it serves. A simulator bundle is signed
 * ad hoc, a device bundle with a provisioning profile.
 */
async function package_app(init: Init) {
  const directory = init.build.join("ios");
  const app = directory.join(`${file_name(init.name)}.app`);
  const executable = await cached({
    cache: init.cache,
    platform: init.platform,
  });

  await directory.createDirectory();
  await app.remove({ recursive: true });
  await app.createDirectory();

  await executable.copy(app.join(executable_name));
  await app.join("Info.plist").write(plist.info({
    id: init.id,
    name: init.name,
    platform: init.platform,
    info: init.info,
  }));

  if (is.defined(init.resources) && await init.resources.exists()) {
    await init.resources.copy(app.join("static"));
  }

  if (init.platform === "device") {
    if (is.undefined(init.signing)) {
      throw errors.unsigned();
    }

    await signing.sign({
      ...init.signing,
      app,
      id: init.id,
      scratch: init.scratch,
    });
  } else {
    await tools.codesign([
      "--force", "--sign", "-", "--timestamp=none", app.path,
    ]);
  }

  return app;
}

const host = { package_app, file_name };

export default host;
