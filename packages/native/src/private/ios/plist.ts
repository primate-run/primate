import is from "@rcompat/is";

export type PlistValue = string | number | boolean | PlistValue[]
  | { [key: string]: PlistValue };

export type Info = { [key: string]: PlistValue };

export type Platform = "simulator" | "device";

export type Init = {
  id: string;
  name: string;
  platform: Platform;
  info?: Info;
};

const minimum_os = "16.0";

const shortcuts: Record<string, string[]> = {
  name: ["CFBundleDisplayName", "CFBundleName"],
  bundleIdentifier: ["CFBundleIdentifier"],
  version: ["CFBundleShortVersionString"],
  build: ["CFBundleVersion"],
};

function defaults({ id, name, platform }: Init): Info {
  return {
    CFBundleExecutable: "host",
    CFBundleIdentifier: id,
    CFBundleName: name,
    CFBundleDisplayName: name,
    CFBundlePackageType: "APPL",
    CFBundleShortVersionString: "0.0.1",
    CFBundleVersion: "1",
    CFBundleSupportedPlatforms: [
      platform === "device" ? "iPhoneOS" : "iPhoneSimulator",
    ],
    MinimumOSVersion: minimum_os,
    UIDeviceFamily: [1, 2],
    UIApplicationSupportsMultipleScenes: false,
    UILaunchScreen: {},
    UISupportedInterfaceOrientations: [
      "UIInterfaceOrientationPortrait",
      "UIInterfaceOrientationLandscapeLeft",
      "UIInterfaceOrientationLandscapeRight",
    ],
    NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
  };
}

function is_record(value: PlistValue | undefined): value is Info {
  return is.dict(value);
}

function merge(base: Info, override: Info): Info {
  const merged = { ...base };

  for (const [key, value] of Object.entries(override)) {
    const previous = merged[key];

    merged[key] = is_record(previous) && is_record(value)
      ? merge(previous, value)
      : value;
  }

  return merged;
}

function expand(source: Info): Info {
  const expanded = { ...source };

  for (const [shortcut, keys] of Object.entries(shortcuts)) {
    const value = expanded[shortcut];

    if (is.undefined(value)) {
      continue;
    }

    delete expanded[shortcut];

    for (const key of keys) {
      expanded[key] ??= value;
    }
  }

  return expanded;
}

function escape(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function render_value(value: PlistValue, depth: number): string {
  const pad = "  ".repeat(depth);

  if (is.boolean(value)) {
    return `<${value ? "true" : "false"}/>`;
  }

  if (is.number(value)) {
    return is.int(value)
      ? `<integer>${value}</integer>`
      : `<real>${value}</real>`;
  }

  if (is.string(value)) {
    return `<string>${escape(value)}</string>`;
  }

  if (is.array(value)) {
    const items = value
      .map(item => `${pad}  ${render_value(item, depth + 1)}`)
      .join("\n");

    return `<array>\n${items}\n${pad}</array>`;
  }

  const entries = Object.entries(value)
    .map(([key, item]) => {
      const rendered = render_value(item, depth + 1);

      return `${pad}  <key>${escape(key)}</key>\n${pad}  ${rendered}`;
    })
    .join("\n");

  return `<dict>\n${entries}\n${pad}</dict>`;
}

const doctype = '<?xml version="1.0" encoding="UTF-8"?>\n'
  + '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"'
  + ' "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
  + '<plist version="1.0">';

function render(values: Info) {
  return `${doctype}
${render_value(values, 0)}
</plist>
`;
}

/**
 * The host app's Info.plist: the defaults an iOS bundle needs to launch, with
 * Info.plist keys — or the `name`, `bundleIdentifier`, `version` and `build`
 * shortcuts — merged over them, dictionaries included.
 */
function info(init: Init) {
  return render(merge(defaults(init), expand(init.info ?? {})));
}

function bundle_id(name: string) {
  const slug = name.toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return `run.primate.${slug}`;
}

const plist = { render, info, bundle_id };

export default plist;
