import type { FileRef } from "@rcompat/fs";
import fs from "@rcompat/fs";
import env from "@rcompat/env";
import error from "@rcompat/error";
import is from "@rcompat/is";
import plist from "#ios/plist";
import type { Info } from "#ios/plist";
import tools from "#ios/tools";

export type Profile = {
  path: string;
  name: string;
  uuid: string;
  team: string;
  prefix: string;
  app_id: string;
  devices: string[];
  entitlements: Info;
};

export type Signing = {
  udid: string;
  team?: string;
  identity?: string;
  profile?: string;
};

type SignInit = Signing & {
  app: FileRef;
  id: string;
  scratch: FileRef;
};

const directories = [
  "Library/Developer/Xcode/UserData/Provisioning Profiles",
  "Library/MobileDevice/Provisioning Profiles",
];

function uncovered(id: string, team: string | undefined, found: string[]) {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`no provisioning profile covers ${id}${is.undefined(team) ? "" : ` for team ${team}`}: open the app in Xcode once, or set \`ios.plist.info.bundleIdentifier\` to a bundle id one of these profiles covers: ${found.length === 0 ? "none found" : found.join(", ")}`;
}

function unregistered(udid: string, id: string, names: string[]) {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`${udid} is not registered in the provisioning profiles that cover ${id} (${names.join(", ")}): add the device in Xcode under Window > Devices and Simulators`;
}

function no_identity() {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`no Apple Development signing identity in your keychain: add your Apple ID in Xcode > Settings > Accounts and download a development certificate`;
}

function wrong_identity(wanted: string, found: string[]) {
  // eslint-disable-next-line @stylistic/max-len
  return error.template`no Apple Development identity matching ${wanted}: the keychain has ${found.join(", ")}`;
}

const errors = error.coded({
  uncovered,
  unregistered,
  no_identity,
  wrong_identity,
});

async function extract(file: FileRef, key: string, format = "raw") {
  const result = await tools.plutil([
    "-extract", key, format, "-o", "-", file.path,
  ]);

  return result.success ? result.stdout.trim() : undefined;
}

async function decoded(profile: FileRef, scratch: FileRef) {
  const result = await tools.security(["cms", "-D", "-i", profile.path]);

  if (!result.success) {
    return undefined;
  }

  const file = scratch.join("profile.plist");
  await file.write(result.stdout);

  return file;
}

async function read_profile(path: FileRef, scratch: FileRef) {
  const file = await decoded(path, scratch);

  if (is.undefined(file)) {
    return undefined;
  }

  const team = await extract(file, "TeamIdentifier.0");
  const app_id = await extract(file, "Entitlements.application-identifier");
  const granted = await extract(file, "Entitlements", "json");
  const name = await extract(file, "Name");

  if (is.undefined(team) || is.undefined(app_id) || is.undefined(granted)
    || is.undefined(name)) {
    return undefined;
  }

  const devices = await extract(file, "ProvisionedDevices", "json");

  return {
    path: path.path,
    name,
    uuid: await extract(file, "UUID") ?? "",
    team,
    prefix: await extract(file, "ApplicationIdentifierPrefix.0") ?? team,
    app_id,
    devices: is.undefined(devices) ? [] : JSON.parse(devices) as string[],
    entitlements: JSON.parse(granted) as Info,
  } satisfies Profile;
}

/** Every provisioning profile on this Mac, from both paths Xcode uses. */
async function profiles({ scratch }: { scratch: FileRef }): Promise<Profile[]> {
  const found: Profile[] = [];

  for (const directory of directories) {
    const root = fs.resolve(`${env.get("HOME")}/${directory}`);

    if (!await root.exists()) {
      continue;
    }

    for (const file of await root.files({ recursive: true })) {
      if (file.extension !== ".mobileprovision") {
        continue;
      }

      const profile = await read_profile(file, scratch);

      if (is.defined(profile)) {
        found.push(profile);
      }
    }
  }

  return found;
}

function wildcard(pattern: string) {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  return new RegExp(`^${escaped.replaceAll("\\*", ".*")}$`);
}

// A profile's app id carries the team prefix, so matching happens against
// `<prefix>.<bundle id>`; a wildcard profile covers any id under its prefix.
function covers(profile: Profile, id: string) {
  return wildcard(profile.app_id).test(`${profile.prefix}.${id}`);
}

function specific(profile: Profile, id: string) {
  return profile.app_id === `${profile.prefix}.${id}`;
}

async function profile_for(init: {
  id: string;
  signing: Signing;
  scratch: FileRef;
}) {
  const { id, signing, scratch } = init;
  const found = await profiles({ scratch });
  const candidates = found
    .filter(profile => is.undefined(signing.team)
      || profile.team === signing.team)
    .filter(profile => is.undefined(signing.profile)
      || profile.name === signing.profile
      || profile.uuid === signing.profile
      || profile.path === signing.profile)
    .filter(profile => covers(profile, id));

  if (candidates.length === 0) {
    throw errors.uncovered(id, signing.team,
      found.map(profile => profile.name));
  }

  const for_device = candidates
    .filter(profile => profile.devices.includes(signing.udid));

  if (for_device.length === 0) {
    throw errors.unregistered(signing.udid, id,
      candidates.map(profile => profile.name));
  }

  return for_device
    .toSorted((left, right) =>
      Number(specific(right, id)) - Number(specific(left, id)))[0];
}

/** The Apple Development identity to sign a device build with. */
async function identity(wanted?: string) {
  const result = await tools.security([
    "find-identity", "-v", "-p", "codesigning",
  ]);
  const identities = result.stdout.split("\n").flatMap(line => {
    const match = line.match(/"(.+)"/);

    return is.null(match) ? [] : [match[1]];
  });
  const development = identities.filter(name =>
    name.startsWith("Apple Development")
    || name.startsWith("iPhone Developer"));

  if (development.length === 0) {
    throw errors.no_identity();
  }

  if (is.undefined(wanted)) {
    return development[0];
  }

  const match = development.find(name =>
    name.toLowerCase().includes(wanted.toLowerCase()));

  if (is.undefined(match)) {
    throw errors.wrong_identity(wanted, development);
  }

  return match;
}

function entitlements({ profile, id }: { profile: Profile; id: string }) {
  const app_id = `${profile.prefix}.${id}`;
  const groups = profile.entitlements["keychain-access-groups"];

  return {
    ...profile.entitlements,
    "application-identifier": app_id,
    "com.apple.developer.team-identifier": profile.team,
    "keychain-access-groups": is.array(groups)
      ? groups.map(group => group === `${profile.prefix}.*` ? app_id : group)
      : [app_id],
  } as Info;
}

/**
 * Signs a device build the way Xcode does: the profile's entitlements with the
 * app id made concrete, the profile embedded in the bundle, and the
 * entitlements left next to it so a failed install can be diagnosed.
 */
async function sign(init: SignInit) {
  const profile = await profile_for({
    id: init.id,
    signing: init,
    scratch: init.scratch,
  });
  const signer = await identity(init.identity);
  const file = init.scratch.join(`${init.id}.entitlements`);

  await file.write(plist.render(entitlements({ profile, id: init.id })));
  const embedded = init.app.join("embedded.mobileprovision");

  await embedded.write(await fs.resolve(profile.path).bytes());

  await tools.codesign([
    "--force",
    "--sign", signer,
    "--entitlements", file.path,
    "--timestamp=none",
    "--generate-entitlement-der",
    init.app.path,
  ]);

  return { profile, identity: signer };
}

const signing = { profiles, identity, sign };

export default signing;
