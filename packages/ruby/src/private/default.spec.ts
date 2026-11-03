import default_module from "#default";
import env from "@rcompat/env";
import fs from "@rcompat/fs";
import io from "@rcompat/io";
import test from "@rcompat/test";

const base = fs.ref(`/tmp/primate-ruby-gemfile-${Date.now()}`);

test.ended(async () => {
  if (await base.exists()) await base.remove({ recursive: true });
});

test.case(
  "passes shell metacharacters in Gemfile paths literally",
  async assert => {
    const marker = base.join("injected");
    const root = base.join(`project$(touch ${marker.path})`);
    const bin = base.join("bin");
    const capture = root.join("Gemfile.capture");
    const bundle = bin.join("bundle");

    await root.createDirectory();
    await bin.createDirectory();
    await bundle.write([
      "#!/bin/sh",
      "printf '%s' \"$BUNDLE_GEMFILE\""
        + " > \"${BUNDLE_GEMFILE}.capture\"",
      "printf '0.43.0\\n'",
      "",
    ].join("\n"));
    await io.run(`chmod +x ${JSON.stringify(bundle.path)}`);

    const environment = env.toJSON();
    environment.PATH = `${bin.path}:${environment.PATH}`;
    assert(await default_module.gem_version(root, environment))
      .equals("0.43.0");

    assert(await marker.exists()).false();
    assert(await capture.text()).equals(root.join("Gemfile").path);
  },
);
