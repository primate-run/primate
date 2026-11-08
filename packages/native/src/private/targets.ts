import type { Target } from "@primate/core";

const runner = () => { };

export interface NativeTarget extends Target {
  exe: string;
  flags: string;
}

const targets: NativeTarget[] = [
  {
    exe: "app",
    flags: "--target=bun-linux-x64",
    name: "linux-x64",
    runner,
    target: "linux-x64",
    conditions: ["bun", "node"],
    externals: ["bun:*", "node:*"],
  },
  {
    exe: "app.exe",
    flags: "--target=bun-windows-x64",
    name: "windows-x64",
    runner,
    target: "windows-x64",
    conditions: ["bun", "node"],
    externals: ["bun:*", "node:*"],
  },
  {
    exe: "app",
    flags: "--target=bun-darwin-x64",
    name: "darwin-x64",
    runner,
    target: "darwin-x64",
    conditions: ["bun", "node"],
    externals: ["bun:*", "node:*"],
  },
  {
    exe: "app",
    flags: "--target=bun-darwin-arm64",
    name: "darwin-arm64",
    runner,
    target: "darwin-arm64",
    conditions: ["bun", "node"],
    externals: ["bun:*", "node:*"],
  },
  {
    // A WKWebView host in the iOS Simulator: in development it points at the
    // server on this machine, and a build bundles a static export instead.
    exe: "app",
    flags: "",
    name: "ios",
    runner,
    target: "ios",
    conditions: ["bun", "node"],
    externals: ["bun:*", "node:*"],
  },
  {
    // The same host built and signed for a real iPhone: a build only, since the
    // app has no server of its own there.
    exe: "app",
    flags: "",
    name: "ios-device",
    runner,
    target: "ios-device",
    conditions: ["bun", "node"],
    externals: ["bun:*", "node:*"],
  },
];

targets.push({
  ...targets.find(t => t.target === `${process.platform}-${process.arch}`)!,
  name: "desktop",
});

export default targets;
