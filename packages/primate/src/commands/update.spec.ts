import test from "@rcompat/test";
import guide, { type Metadata } from "#commands/update-guide";
import version, { type Resolver } from "#commands/update-version";

const metadata: Metadata = {
  schema: 1,
  current: { line: "0.45", version: "0.45.3" },
  transitions: [
    {
      from: "0.43",
      to: { line: "0.44", version: "0.44.2" },
      required: [{ text: "Apply the 0.44 changes", commands: ["check-44"] }],
      optional: [],
      verify: ["verify-44"],
      documentation: "https://primate.run/blog/primate-044",
    },
    {
      from: "0.44",
      to: { line: "0.45", version: "0.45.3" },
      required: [],
      optional: [{ text: "Consider the new API", commands: [] }],
      verify: [],
      documentation: "https://primate.run/blog/primate-045",
    },
  ],
};

test.case("discovers the installed application package", async assert => {
  const seen: string[] = [];
  const resolver: Resolver = {
    resolve(specifier, from) {
      seen.push(specifier, from);
      return "/app/node_modules/primate/lib/public/index.js";
    },
    async packageJSON(from) {
      seen.push(String(from));
      return { name: "primate", version: "0.43.7" };
    },
  };

  const installed = await version.installed("/app", resolver);
  assert(installed.raw).equals("0.43.7");
  assert(seen).equals([
    "primate",
    "/app",
    "/app/node_modules/primate/lib/public",
  ]);
});

test.case("selects only the immediate next release line", assert => {
  const selected = guide.select(metadata, version.parse("0.43.1"));
  assert(selected.status).equals("transition");
  if (selected.status !== "transition") return;
  assert(selected.transition.to.version).equals("0.44.2");
  assert(guide.render(version.parse("0.43.1"), selected))
    .includes("Next:      0.44.2")
    .includes("$ check-44")
    .includes("$ verify-44")
    .not.includes("0.45.3");
});

test.case("distinguishes patches from release-line transitions", assert => {
  const patch = guide.select(metadata, version.parse("0.45.1"));
  const current = guide.select(metadata, version.parse("0.45.3"));
  assert(patch.status).equals("current");
  assert(current.status).equals("current");
  if (patch.status !== "current" || current.status !== "current") return;
  assert(patch.patch).true();
  assert(current.patch).false();
});

test.case("does not treat a missing guide as current", assert => {
  const selected = guide.select(metadata, version.parse("0.42.9"));
  assert(selected.status).equals("missing");
  assert(guide.render(version.parse("0.42.9"), selected))
    .includes("does not mean that no migration is required");
});

test.case("rejects prerelease targets and unsafe display text", assert => {
  const prerelease = structuredClone(metadata);
  prerelease.transitions[0].to.version = "0.44.2-pre";
  assert(() => guide.parse(prerelease)).throws();

  const unsafe = structuredClone(metadata);
  unsafe.transitions[0].required[0].text = "safe\u001b[2Junsafe";
  assert(() => guide.parse(unsafe)).throws();
});

test.case("loads metadata without executing instructions", async assert => {
  const called = 0;
  const remote = structuredClone(metadata);
  remote.transitions[0].required[0].commands = ["called += 1"];
  const loaded = await guide.load(async () =>
    new Response(JSON.stringify(remote), { status: 200 }));

  assert(called).equals(0);
  assert(loaded.transitions[0].required[0].commands).equals(["called += 1"]);
});

test.case("stops reading oversized streamed metadata", async assert => {
  let chunks = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      chunks += 1;
      if (chunks === 1) {
        controller.enqueue(new Uint8Array(256 * 1024 + 1));
      } else {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(metadata)));
        controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  }, { highWaterMark: 0 });

  await assert(async () => guide.load(async () => new Response(body)))
    .throws("upgrade metadata exceeds the size limit");
  assert(chunks).equals(1);
  assert(cancelled).true();
});

test.case("rejects unpublished transitions", assert => {
  const unpublished = structuredClone(metadata);
  unpublished.transitions.push({
    from: "0.45",
    to: { line: "0.46", version: "0.46.0" },
    required: [],
    optional: [],
    verify: [],
    documentation: "https://primate.run/blog/primate-046",
  });
  assert(() => guide.parse(unpublished)).throws();
});

test.case("reports metadata loading failures", async assert => {
  await assert(async () => guide.load(async () =>
    new Response("", { status: 503 })))
    .throws("upgrade metadata request failed with HTTP 503");
  await assert(async () => guide.load(async () => {
    throw new Error("offline");
  })).throws("could not fetch upgrade metadata from "
    + "https://primate.run/upgrade-guides/v1.json");
  await assert(async () => guide.load(async () => new Response("{}")))
    .throws("upgrade metadata is malformed or incompatible");
});
