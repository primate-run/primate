import p from "pema";

const schema = p({
  artifacts: p.string.default(
    ".primate/kotlin-build/compileSync/wasmJs/main/productionExecutable/kotlin",
  ),
  bootstrap: p.string.default(
    ".primate-kotlin/src/run/primate/generated/Bootstrap.kt",
  ),
  command: p.string.default(
    "./gradlew compileProductionExecutableKotlinWasmJs --warning-mode=all",
  ),
  developmentArtifacts: p.string.optional(),
  developmentCommand: p.string.optional(),
  developmentTask: p.string.default(
    "compileDevelopmentExecutableKotlinWasmJs",
  ),
  developmentTooling: p.boolean.default(true),
  developmentToolingCommand: p.string.optional(),
  extension: p.string.optional(),
  inputs: p.array(p.string).default([
    "build.gradle",
    "build.gradle.kts",
    "settings.gradle",
    "settings.gradle.kts",
    "gradle.properties",
    "gradle",
    "buildSrc",
    "src",
  ]),
});

const development = {
  artifacts: ".primate/kotlin-build/compileSync/wasmJs/main/"
    + "developmentExecutable/kotlin",
  command: "./gradlew compileDevelopmentExecutableKotlinWasmJs "
    + "--warning-mode=all",
};

const module = {
  development,
  extension: ".kt",
  name: "kotlin",
  schema,
};

type Input = typeof module.schema.input;

export type { Input };
export default module;
