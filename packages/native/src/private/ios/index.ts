import type { App } from "@primate/core";
import type { FileRef } from "@rcompat/fs";
import cli from "@rcompat/cli";
import error from "@rcompat/error";
import is from "@rcompat/is";
import device from "#ios/device";
import type { Signing } from "#ios/signing";
import exporter from "#ios/export";
import host from "#ios/host";
import plist from "#ios/plist";
import type { Info, Platform } from "#ios/plist";
import simulator from "#ios/simulator";
import tools from "#ios/tools";

export type Device = Omit<Signing, "udid"> & {
  name?: string;
  install?: boolean;
};

export type Init = {
  build: FileRef;
  root: FileRef;
  cache: FileRef;
  log: App["log"];
  plist: Info;
};

type Bundle = {
  app: FileRef;
  id: string;
  name: string;
};

const server_timeout = 30000;

function unreachable(bases: string[]) {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`the development server did not answer at ${bases.join(" or ")} within ${server_timeout}ms`;
}

const errors = error.coded({ unreachable });

async function project_name({ root }: { root: FileRef }) {
  const manifest = root.join("package.json");

  if (!await manifest.exists()) {
    return "primate";
  }

  try {
    const { name } = await manifest.json() as { name?: string };

    return name ?? "primate";
  } catch {
    return "primate";
  }
}

function first_string(values: unknown[], fallback: string) {
  for (const value of values) {
    if (is.string(value)) {
      return value;
    }
  }

  return fallback;
}

async function identity({ root, plist: info }: { root: FileRef; plist: Info }) {
  const project = await project_name({ root });
  const name = first_string([
    info.name,
    info.CFBundleDisplayName,
    info.CFBundleName,
  ], project);
  const id = first_string([
    info.bundleIdentifier,
    info.CFBundleIdentifier,
  ], plist.bundle_id(name));

  return { name, id };
}

async function reachable({ port, start }: { port: number; start: string }) {
  const bases = [`http://localhost:${port}/`, `http://127.0.0.1:${port}/`];
  const deadline = Date.now() + server_timeout;

  while (Date.now() < deadline) {
    for (const base of bases) {
      const navigation = new URL(start, base).href;

      try {
        await fetch(navigation, { signal: AbortSignal.timeout(1000) });

        return navigation;
      } catch {
        // not up yet, or the loopback spelling the server does not listen on
      }
    }

    await new Promise(resolve => setTimeout(resolve, 200));
  }

  throw errors.unreachable(bases);
}

function terminate_with_parent({ udid, id }: { udid: string; id: string }) {
  const quit = () => {
    const guard = setTimeout(() => process.exit(0), 3000);

    void tools.simctl(["terminate", udid, id])
      .catch(() => { })
      .finally(() => {
        clearTimeout(guard);
        process.exit(0);
      });
  };

  process.on("SIGINT", quit);
  process.on("SIGTERM", quit);
}

/**
 * Serves the running app to a WKWebView in the iOS Simulator. The simulator
 * shares the machine's network, so the app under development is the server that
 * already runs here.
 */
async function launch_in_simulator(init: Init & {
  start: string;
  port: number;
  simulator?: string;
  debug: boolean;
}) {
  const { name, id } = await identity({ root: init.root, plist: init.plist });
  const target = await simulator.start({
    wanted: init.simulator,
    log: init.log,
  });

  const app = await host.package_app({
    build: init.build,
    cache: init.cache,
    scratch: init.build.join("ios", ".scratch"),
    platform: "simulator",
    id,
    name,
    info: init.plist,
  });

  const url = await reachable({ port: init.port, start: init.start });

  await tools.simctl(["install", target.udid, app.path]);

  const launch = ["launch", "--terminate-running-process", target.udid, id,
    "--url", url];

  if (init.debug) {
    launch.push("--inspect");
  }

  await tools.simctl(launch);

  terminate_with_parent({ udid: target.udid, id });
  init.log.system`${target.name} connected, ${url}`;
}

async function package_offline_app(init: Init & {
  platform: Platform;
  signing?: Signing;
}) {
  const { name, id } = await identity({ root: init.root, plist: init.plist });
  const scratch = init.build.join("ios", ".scratch");

  await scratch.createDirectory();

  const resources = await exporter.static_app({
    build: init.build,
    root: init.root,
    log: init.log,
  });
  const app = await host.package_app({
    build: init.build,
    cache: init.cache,
    scratch,
    platform: init.platform,
    id,
    name,
    info: init.plist,
    resources,
    signing: init.signing,
  });

  return { app, id, name };
}

/** Turns the production build into a simulator app that needs no server. */
async function package_simulator_app(init: Init) {
  const bundle = await package_offline_app({ ...init, platform: "simulator" });
  const path = cli.fg.dim(bundle.app.path);

  init.log.system`app written to ${path}`;
  init.log.system`run it with xcrun simctl install booted ${path}`
    + ` && xcrun simctl launch booted ${bundle.id}`;

  return bundle;
}

/**
 * Builds the offline app for a paired iPhone, signed with one of this Mac's
 * provisioning profiles, and installs it unless `install` is false.
 */
async function package_device_app(init: Init & { device: Device }) {
  const { name: wanted, install = true, ...signing } = init.device;
  const scratch = init.build.join("ios", ".scratch");

  await scratch.createDirectory();

  const target = await device.pick({ wanted, scratch, log: init.log });
  const bundle: Bundle = await package_offline_app({
    ...init,
    platform: "device",
    signing: { ...signing, udid: target.udid },
  });

  init.log.system`app written to ${cli.fg.dim(bundle.app.path)}`;

  if (!install) {
    return { ...bundle, device: target };
  }

  await device.install({ device: target, app: bundle.app });

  const problem = await device.launch({ device: target, id: bundle.id });

  if (is.undefined(problem)) {
    init.log.system`installed and launched on ${target.name}`;
  } else {
    init.log.system`installed on ${target.name}, not launched: ${problem}`;
  }

  return { ...bundle, device: target };
}

const ios = { launch_in_simulator, package_simulator_app, package_device_app };

export default ios;
