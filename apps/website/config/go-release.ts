import is from "@rcompat/is";
import p from "pema";

const REPOPACK = "https://repopack.com";
const CHANNELS = `${REPOPACK}/api/v0/projects/primate/releases`
  + "/products/primate-go/channels";
const SHORT_CACHE = "public, max-age=60";

const channels_schema = p({
  channels: p.array(p({ id: p.uint, name: p.string })),
});

const discovery_schema = p({
  release: p({
    artifacts: p.array(p({ name: p.string, url: p.string })),
  }),
});

function unavailable() {
  return new Response("release service unavailable", { status: 502 });
}

async function current(
  name: string,
  content_type: string,
  fetcher: typeof fetch = fetch,
) {
  const listing = await fetcher(CHANNELS);
  if (listing.status === 404) return null;
  if (!listing.ok) return unavailable();

  const { channels } = channels_schema.parse(await listing.json());
  const stable = channels.find(channel => channel.name === "stable");
  if (is.undefined(stable)) return null;

  const response = await fetcher(`${CHANNELS}/id-${stable.id}`);
  if (response.status === 404) return null;
  if (!response.ok) return unavailable();

  const discovery = discovery_schema.parse(await response.json());
  const artifact = discovery.release.artifacts
    .find(candidate => candidate.name === name);
  if (is.undefined(artifact)) return null;

  const upstream = await fetcher(new URL(artifact.url, REPOPACK));
  if (!upstream.ok) return unavailable();
  return new Response(upstream.body, {
    headers: {
      "Cache-Control": SHORT_CACHE,
      "Content-Type": content_type,
    },
  });
}

const go_release = { current };

export default go_release;
