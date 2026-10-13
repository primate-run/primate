import launcher from "#launcher";
import test from "@rcompat/test";

const init = {
  target: "darwin-arm64",
  url: "http://127.0.0.1:6161/",
  debug: true,
  width: 1280,
  height: 720,
};

test.case("is a thin call into @primate/native/launcher", assert => {
  const script = launcher(init);
  assert(script.includes('import launch from "@primate/native/launcher"'))
    .true();
  assert(script.includes("launch({")).true();
});

test.case("uses the build-selected webview target", assert => {
  const script = launcher(init);
  assert(script
    .includes(`import target from "@primate/native/target/${init.target}"`))
    .true();
  assert(script.includes(`"target":"${init.target}"`)).true();
});

test.case("embeds the start URL, debug mode and window dimensions", assert => {
  const script = launcher(init);
  assert(script.includes(`"url":"${init.url}"`)).true();
  assert(script.includes(`"debug":${init.debug}`)).true();
  assert(script.includes(`"width":${init.width}`)).true();
  assert(script.includes(`"height":${init.height}`)).true();
});

test.case("passes Bun's entry path for embedded detection", assert => {
  const script = launcher(init);
  assert(script.includes("entry: import.meta.path")).true();
});

test.case("embeds the bundled server with a literal import", assert => {
  const script = launcher(init);
  assert(script.includes(`server: () => import("./server.js")`)).true();
});