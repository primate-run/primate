import plist from "#ios/plist";
import test from "@rcompat/test";

test.case("gives a simulator bundle the simulator platform", assert => {
  const info = plist.info({
    id: "run.primate.app",
    name: "primate",
    platform: "simulator",
  });

  assert(info.includes("<string>iPhoneSimulator</string>")).true();
});

test.case("gives a device bundle the device platform", assert => {
  const info = plist.info({
    id: "run.primate.app",
    name: "primate",
    platform: "device",
  });

  assert(info.includes("<string>iPhoneOS</string>")).true();
  assert(info.includes("iPhoneSimulator")).false();
});

test.case("applies the name, bundle id and version shortcuts", assert => {
  const info = plist.info({
    id: "run.primate.app",
    name: "primate",
    platform: "simulator",
    info: {
      name: "Primate Mobile",
      bundleIdentifier: "run.primate.mobile",
      version: "1.2.3",
      build: "7",
    },
  });

  assert(info.includes("<string>Primate Mobile</string>")).true();
  assert(info.includes("<string>run.primate.mobile</string>")).true();
  assert(info.includes("<string>1.2.3</string>")).true();
  assert(info.includes("<string>7</string>")).true();
  assert(info.includes("bundleIdentifier")).false();
});

test.case("merges dictionaries instead of replacing them", assert => {
  const info = plist.info({
    id: "run.primate.app",
    name: "primate",
    platform: "device",
    info: {
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
    },
  });

  assert(info.includes("NSAllowsArbitraryLoads")).true();
  assert(info.includes("NSAllowsLocalNetworking")).true();
});

test.case("renders arrays and booleans as plist values", assert => {
  const info = plist.info({
    id: "run.primate.app",
    name: "primate",
    platform: "simulator",
    info: {
      UISupportedInterfaceOrientations: ["UIInterfaceOrientationPortrait"],
      UIApplicationSupportsMultipleScenes: false,
    },
  });

  assert(info.includes("<array>")).true();
  assert(info.includes("<string>UIInterfaceOrientationPortrait</string>"))
    .true();
  assert(info.includes("<false/>")).true();
});

test.case("escapes markup in values", assert => {
  const info = plist.info({
    id: "run.primate.app",
    name: "primate",
    platform: "simulator",
    info: { name: "a & b" },
  });

  assert(info.includes("<string>a &amp; b</string>")).true();
});

test.case("derives a bundle id from the project name", assert => {
  assert(plist.bundle_id("Primate Mobile"))
    .equals("run.primate.primate-mobile");
  assert(plist.bundle_id("primate_desktop"))
    .equals("run.primate.primate-desktop");
});
