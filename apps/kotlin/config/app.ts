import kotlin from "@primate/kotlin";
import svelte from "@primate/svelte";
import env from "@rcompat/env";
import type { Module } from "primate";
import app from "primate/app";
import database from "./db";
import error_probe from "./error-probe";
import session from "./session";

const session_transaction: Module = {
  name: "kotlin/session-transaction",
  setup({ onHandle, onRoute }) {
    onHandle(async (request, next) => {
      if (request.url.pathname !== "/session") {
        return next(request);
      }
      if (request.query.try("action") === "autocommit") {
        return next(request);
      }
      const action = request.query.try("action") ?? "create";
      if (action.startsWith("commit-")) return next(request);
      const should_commit = !action.endsWith("-rollback")
        && action !== "reject" && action !== "throw";
      await using transaction = await database.transaction();
      try {
        const response = await next(request);
        if (should_commit) await transaction.commit();
        return response;
      } catch (error) {
        if (should_commit) await transaction.commit();
        throw error;
      }
    });
    onRoute(async (request, next) => {
      if (request.url.pathname !== "/session"
        || request.query.try("action")?.startsWith("commit-") !== true) {
        return next(request);
      }
      await using transaction = await database.transaction();
      const scope = request.query.try("scope") ?? "none";
      await session.create({ value: scope });
      await transaction.commit();
      return next(request);
    });
  },
};

export default app({
  conditions: ["@primate/source"],
  modules: [session_transaction, error_probe.module, kotlin({
    developmentArtifacts: ".primate/kotlin-build/compileSync/wasmJs/main/"
      + "developmentExecutable/kotlin",
    developmentCommand: env.try("PRIMATE_KOTLIN_DEVELOPMENT_COMMAND")
      ?? "../../backends/kotlin/gradle.sh "
        + ":fixture:compileDevelopmentExecutableKotlinWasmJs "
        + "--warning-mode=all",
    developmentTask: ":fixture:compileDevelopmentExecutableKotlinWasmJs",
    developmentTooling: env.try("PRIMATE_KOTLIN_TOOLING_MODE") !== "command",
    developmentToolingCommand: "../../backends/kotlin/tooling.sh",
    command: "../../backends/kotlin/gradle.sh "
      + ":fixture:compileProductionExecutableKotlinWasmJs --warning-mode=all",
  }), svelte()],
});
