#!/usr/bin/env node
import core from "@primate/core";
import runtime from "@rcompat/runtime";
import find from "./commands/index.js";

try {
  await find(runtime.args)();
} catch (cause) {
  core.logger("error").error(cause);
  runtime.exit(1);
}
