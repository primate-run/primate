import test from "@rcompat/test";
import update from "#private/update";
import version, { type Resolver } from "#private/version";

test.case("discovers the installed application package", async assert => {
  const seen: string[] = [];
  const resolver: Resolver = {
    resolve(specifier, from) {
      seen.push(specifier, from);
      return "/app/node_modules/primate/lib/public/index.js";
    },
    async packageJSON(from) {
      seen.push(String(from));
      return { name: "primate", version: "0.44.0" };
    },
  };

  const installed = await version.installed("/app", resolver);
  assert(installed.raw).equals("0.44.0");
  assert(seen).equals([
    "primate",
    "/app",
    "/app/node_modules/primate/lib/public",
  ]);
});

test.case("reports the current release without upgrade todos", assert => {
  const installed = version.parse("0.44.0");
  const result = update.parse({ current: "0.44", to: null, todos: [] }, "0.44");

  assert(update.render(installed, result))
    .includes("Installed: 0.44.0")
    .includes("Current:   0.44")
    .includes("This application is on the current stable release line.")
    .not.includes("Upgrade todos:");
});

test.case("reports one configured next release", assert => {
  const installed = version.parse("0.44.3");
  const result = update.parse({
    current: "0.45",
    to: "0.45",
    todos: ["Apply the actual 0.45 change", "Run the focused tests"],
  }, "0.44");

  assert(update.render(installed, result))
    .includes("Current:   0.45")
    .includes("Next:      0.45")
    .includes("1. Apply the actual 0.45 change")
    .includes("2. Run the focused tests");
});

test.case("requests only the installed release line", async assert => {
  let requested = "";
  const result = await update.load("0.44", async input => {
    requested = String(input);
    return new Response(JSON.stringify({
      current: "0.44",
      to: null,
      todos: [],
    }));
  });

  assert(requested).equals("https://primate.run/update?from=0.44");
  assert(result).equals({ current: "0.44", to: null, todos: [] });
});

for (const [status, message] of [
  [400, "from must be a release line"],
  [404, "unknown release line"],
] as const) {
  test.case(`distinguishes HTTP ${status} update errors`, async assert => {
    await assert(async () => update.load("0.44", async () =>
      new Response(JSON.stringify({ error: message }), { status })))
      .throws(`update request failed with HTTP ${status}: ${message}`);
  });
}

test.case("rejects malformed and non-linear update responses", assert => {
  assert(() => update.parse({
    current: "0.44",
    to: null,
    todos: ["unexpected"],
  }, "0.44")).throws("invalid update response");
  assert(() => update.parse({
    current: "0.46",
    to: "0.46",
    todos: [],
  }, "0.44")).throws("invalid update response");
  assert(() => update.parse({
    current: "0.45",
    to: "0.45",
    todos: ["safe\u001b[2Junsafe"],
  }, "0.44")).throws("invalid update response");
});

test.case("stops reading oversized update responses", async assert => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(256 * 1024 + 1));
    },
    cancel() {
      cancelled = true;
    },
  }, { highWaterMark: 0 });

  await assert(async () => update.load("0.44", async () => new Response(body)))
    .throws("update response exceeds the size limit");
  assert(cancelled).true();
});

test.case("reports update request failures", async assert => {
  await assert(async () => update.load("0.44", async () => {
    throw new Error("offline");
  })).throws("could not fetch update information from "
    + "https://primate.run/update?from=0.44");
});
