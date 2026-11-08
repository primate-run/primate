import fs from "@rcompat/fs";
import test from "@rcompat/test";
import development_file from "./development-file.ts";

test.case("preserves a pre-existing development file", async assert => {
  const directory = fs.ref(import.meta.dirname)
    .join(`development-file-${crypto.randomUUID()}`);
  const properties = directory.join("gradle.properties");
  const contents = "org.gradle.configuration-cache=true\n";
  await directory.createDirectory();
  await properties.write(contents);

  try {
    let rejected = false;
    try {
      await development_file.available(properties);
    } catch {
      rejected = true;
    } finally {
      await development_file.remove(properties, false);
    }

    assert(rejected).true();
    assert(await properties.text()).equals(contents);
  } finally {
    await directory.remove({ recursive: true });
  }
});
