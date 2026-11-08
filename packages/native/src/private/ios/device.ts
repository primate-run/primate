import type { App } from "@primate/core";
import type { FileRef } from "@rcompat/fs";
import error from "@rcompat/error";
import is from "@rcompat/is";
import tools from "#ios/tools";

export type Device = {
  identifier: string;
  udid: string;
  name: string;
  model: string;
};

type RawDevice = {
  identifier?: string;
  connectionProperties?: { pairingState?: string };
  deviceProperties?: { name?: string };
  hardwareProperties?: {
    udid?: string;
    platform?: string;
    marketingName?: string;
  };
};

type Log = App["log"];

function none() {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`no paired iOS device: connect an iPhone over the cable or the local network, then enable Developer Mode in Settings > Privacy & Security > Developer Mode`;
}

function several(names: string[]) {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`several iOS devices are paired (${names.join(", ")}): set \`ios.device.name\` to the one to build for`;
}

function unknown(wanted: string, names: string[]) {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`no paired iOS device named ${wanted}: paired devices are ${names.join(", ")}`;
}

const errors = error.coded({ none, several, unknown });

// A profile lists the classic UDID (00008101-…), while devicectl identifies
// devices by its own UUID, so both are kept here.
function to_device(raw: RawDevice): Device | undefined {
  const hardware = raw.hardwareProperties;
  const paired = raw.connectionProperties?.pairingState === "paired";

  if (is.undefined(raw.identifier) || is.undefined(hardware?.udid)
    || hardware.platform !== "iOS" || !paired) {
    return undefined;
  }

  return {
    identifier: raw.identifier,
    udid: hardware.udid,
    name: raw.deviceProperties?.name
      ?? hardware.marketingName
      ?? raw.identifier,
    model: hardware.marketingName ?? "iOS device",
  };
}

async function list({ scratch }: { scratch: FileRef }): Promise<Device[]> {
  const output = scratch.join("devices.json");

  try {
    await tools.devicectl(["list", "devices", "--json-output", output.path]);

    const report = JSON.parse(await output.text()) as {
      result?: { devices?: RawDevice[] };
    };

    return (report.result?.devices ?? []).flatMap(raw => to_device(raw) ?? []);
  } finally {
    await output.remove();
  }
}

function named(paired: Device[], wanted: string) {
  const device = paired.find(candidate =>
    [candidate.udid, candidate.identifier, candidate.name, candidate.model]
      .some(value => value.toLowerCase() === wanted.toLowerCase()));

  if (is.undefined(device)) {
    throw errors.unknown(wanted, paired.map(candidate => candidate.name));
  }

  return device;
}

function only(paired: Device[]) {
  if (paired.length > 1) {
    throw errors.several(paired.map(device => device.name));
  }

  return paired[0];
}

/** The iPhone to build for: the paired one, or the one the options name. */
async function pick({ wanted, scratch, log }: {
  wanted?: string;
  scratch: FileRef;
  log: Log;
}) {
  const paired = await list({ scratch });

  if (paired.length === 0) {
    throw errors.none();
  }

  const device = is.defined(wanted) ? named(paired, wanted) : only(paired);

  log.system`building for ${device.name}, ${device.model}`;

  return device;
}

function install({ device, app }: { device: Device; app: FileRef }) {
  return tools.devicectl([
    "device", "install", "app", "--device", device.identifier, app.path,
  ]);
}

// Launching fails while the iPhone is locked, which is not worth failing a
// build for: the app is installed by then.
function launch_problem(stderr: string) {
  if (/locked/i.test(stderr)) {
    return "the iPhone is locked";
  }

  return stderr.split("\n")
    .map(line => line.trim())
    .find(line => line.toLowerCase().includes("error"))
    ?? "devicectl could not launch it";
}

async function launch({ device, id }: { device: Device; id: string }) {
  const result = await tools.capture({
    bin: "xcrun",
    args: [
      "devicectl", "device", "process", "launch",
      "--device", device.identifier,
      "--terminate-existing",
      id,
    ],
  });

  return result.success ? undefined : launch_problem(result.stderr);
}

const device = { list, pick, install, launch };

export default device;
