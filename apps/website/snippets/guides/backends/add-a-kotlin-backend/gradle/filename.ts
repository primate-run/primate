import type { FileRef } from "@rcompat/fs";

export default (file: FileRef) => file.name === "SettingsGradle.kts"
  ? "settings.gradle.kts"
  : "build.gradle.kts";
