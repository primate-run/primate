import type { App } from "@primate/core";
import error from "@rcompat/error";
import is from "@rcompat/is";
import tools from "#ios/tools";

export type Device = {
  name: string;
  udid: string;
  state: string;
  isAvailable?: boolean;
};

type DeviceList = {
  devices: Record<string, Device[]>;
};

type Log = App["log"];

function unavailable() {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`no iOS simulator available, install one with \`xcodebuild -downloadPlatform iOS\``;
}

function unknown(wanted: string) {
  return error.template`no available iOS simulator named ${wanted}`;
}

const errors = error.coded({ unavailable, unknown });

async function available_devices(): Promise<Device[]> {
  const list = JSON.parse(await tools.simctl([
    "list", "devices", "available", "--json",
  ])) as DeviceList;

  return Object.entries(list.devices)
    .filter(([runtime]) => runtime.includes("SimRuntime.iOS"))
    .flatMap(([, devices]) => devices)
    .filter(device => device.isAvailable !== false)
    .reverse();
}

function pick_device({ devices, wanted }: {
  devices: Device[];
  wanted?: string;
}) {
  if (is.defined(wanted)) {
    const named = devices.find(device =>
      device.udid === wanted || device.name === wanted);

    if (is.undefined(named)) {
      throw errors.unknown(wanted);
    }

    return named;
  }

  const iphones = devices.filter(candidate =>
    candidate.name.startsWith("iPhone"));
  const device = devices.find(candidate => candidate.state === "Booted")
    ?? iphones.find(candidate => candidate.name.includes("Pro"))
    ?? iphones[0];

  if (is.undefined(device)) {
    throw errors.unavailable();
  }

  return device;
}

async function boot_device(device: Device): Promise<Device> {
  if (device.state === "Booted") {
    return device;
  }

  await tools.simctl(["boot", device.udid]);
  await tools.simctl(["bootstatus", device.udid, "-b"]);

  return { ...device, state: "Booted" };
}

function opened(path: string) {
  return tools.capture({ bin: "open", args: [path] });
}

// Xcode 26 renamed the Simulator window to DeviceHub; older Xcodes still ship
// Simulator.app.
async function show_simulator() {
  const developer = await tools.capture({ bin: "xcode-select", args: ["-p"] });

  if (!developer.success) {
    return;
  }

  const root = developer.stdout.trim();
  const windows = [
    `${root}/Applications/Simulator.app`,
    `${root}/../Applications/DeviceHub.app`,
  ];

  for (const window of windows) {
    const result = await opened(window);

    if (result.success) {
      return;
    }
  }
}

/**
 * Boots the simulator named `wanted` (by name or UDID), else the booted one,
 * else the newest iPhone Pro, and shows its window.
 */
async function start({ wanted, log }: { wanted?: string; log: Log }) {
  const device = pick_device({ devices: await available_devices(), wanted });

  if (device.state !== "Booted") {
    log.system`booting ${device.name}`;
  }

  const booted = await boot_device(device);

  await show_simulator();

  return booted;
}

const simulator = { start };

export default simulator;
