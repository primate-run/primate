import is from "@rcompat/is";
import p from "pema";
import route from "primate/route";

const MODULE = "primate.run/go";
const REPOPACK = "https://repopack.com";
const RELEASES = `${REPOPACK}/api/v0/projects/primate/releases`;
const PRODUCT = `${RELEASES}/products/primate-go/versions`;
const CHANNEL = `${RELEASES}/products/primate-go/channels/~1`;
const SHORT_CACHE = "public, max-age=60";
const IMMUTABLE = "public, max-age=31536000, immutable";
const VERSION = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const Discovery = p({
  release: p({
    artifacts: p.array(p({ name: p.string, url: p.string })),
  }),
});

function text(value: string, content_type: string, cache: string) {
  return new Response(value, {
    headers: {
      "Cache-Control": cache,
      "Content-Type": content_type,
    },
  });
}

function not_found() {
  return new Response("not found", {
    headers: { "Cache-Control": "no-store" },
    status: 404,
  });
}

async function proxy(version: string, filename: string) {
  const name = `${MODULE}/@v/${filename}`;
  const url = `${PRODUCT}/${version}/artifacts/${encodeURIComponent(name)}`;
  const upstream = await fetch(url);
  if (!upstream.ok) {
    return upstream.status === 404 || upstream.status === 410
      ? not_found()
      : new Response("release service unavailable", { status: 502 });
  }

  const content_type = filename.endsWith(".zip")
    ? "application/zip"
    : filename.endsWith(".info")
      ? "application/json"
      : "text/plain; charset=utf-8";
  return new Response(upstream.body, {
    headers: {
      "Cache-Control": IMMUTABLE,
      "Content-Type": content_type,
    },
  });
}

async function current(name: string, content_type: string) {
  const response = await fetch(CHANNEL);
  if (response.status === 404) return null;
  if (!response.ok) {
    return new Response("release service unavailable", { status: 502 });
  }

  const discovery = Discovery.parse(await response.json());
  const artifact = discovery.release.artifacts
    .find(candidate => candidate.name === name);
  if (is.undefined(artifact)) return null;

  const upstream = await fetch(new URL(artifact.url, REPOPACK));
  if (!upstream.ok) {
    return new Response("release service unavailable", { status: 502 });
  }
  return new Response(upstream.body, {
    headers: {
      "Cache-Control": SHORT_CACHE,
      "Content-Type": content_type,
    },
  });
}

export default route({
  async get(request) {
    const raw_artifact = request.path.get("artifact");
    const artifact = is.array(raw_artifact)
      ? raw_artifact.join("/")
      : raw_artifact;

    if (artifact === "@v/list") {
      const result = await current(`${MODULE}/@v/list`, "text/plain");
      return result ?? text("", "text/plain", SHORT_CACHE);
    }

    if (artifact === "@latest") {
      const result = await current(`${MODULE}/@latest`, "application/json");
      return result ?? not_found();
    }

    const matched = artifact.match(/^@v\/(v[^/]+)\.(info|mod|zip)$/);
    if (is.null(matched) || !VERSION.test(matched[1])) return not_found();
    return proxy(matched[1], `${matched[1]}.${matched[2]}`);
  },
});
