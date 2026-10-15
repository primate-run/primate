import fs from "@rcompat/fs";
import io from "@rcompat/io";
import type { RunOptions } from "@rcompat/io";
import runtime from "@rcompat/runtime";

const EXCLUDE = ["website", "native"];
const monoroot = await runtime.projectRoot();
const apps = monoroot.join("apps");
const org_base = (a: string) => `git@github.com:primate-run/${a}-template.git`;
const templates = monoroot.join("../templates");
const ignore = ["build", "node_modules"];
const dirname = fs.ref(import.meta.dirname);
const readme = await dirname.join("README.template.md").text();

async function run(command: string, options?: RunOptions) {
  const result = await io.run(command, options);
  if (!result.success) throw new Error(result.stderr);
  return result.stdout;
}

const get_npm_version = async (name: string) =>
  (await run(`flog view ${name} version`)).split("\n")[0];
const has_changes = async (cwd: string) => {
  const status = await run("git status --porcelain", { cwd });
  console.log("status", status);
  return status.trim().length > 0;
};

for (const app of await apps.dirs()) {
  if (EXCLUDE.includes(app.name)) continue;

  const target = templates.join(app.name);

  if (await target.exists()) await target.remove({ recursive: true });
  const command = `git clone --bare ${org_base(app.name)} ${app.name}/.git`;
  await run(command, { cwd: templates.path });
  await run("git --git-dir=.git config --bool core.bare false", {
    cwd: target.path,
  });

  // copy metafiles from root
  await Promise.all([".gitignore", "LICENSE"].map(filename =>
    monoroot.join(filename).copy(target.join(filename)),
  ));
  //
  for (const file of await app.files()) {
    if (ignore.includes(file.name)) continue;
    if (file.name === "package.json") {
      const pkg_json = await file.json() as any;
      await target.join("README.md").write(readme.replaceAll("DESC",
        pkg_json.description));
      for (const [key, value] of Object.entries(pkg_json.dependencies)) {
        if (value === "workspace:^") {
          pkg_json.dependencies[key] = `^${await get_npm_version(key)}`;
        }
      }
      await target.join("package.json").writeJSON(pkg_json);
    } else {
      await file.copy(target.join(file.name));
    }
  }
  for (const file of await app.dirs()) {
    if (ignore.includes(file.name)) continue;
    await file.copy(target.join(file.name));
  }
  await run("git add -A", { cwd: target.path });
  if (await has_changes(target.path)) {
    await run("git commit -m \"sync\"", { cwd: target.path });
    await run("git push --set-upstream origin master", { cwd: target.path });
    console.log(`✓ ${app.name}: changes pushed`);
  } else {
    console.log(`✓ ${app.name}: no changes`);
  }
}
