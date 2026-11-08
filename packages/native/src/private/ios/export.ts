import type { App, ServeApp } from "@primate/core";
import type { FileRef } from "@rcompat/fs";
import error from "@rcompat/error";
import is from "@rcompat/is";

export type Fetcher = (url: URL, init?: RequestInit) => Promise<Response>;

type Init = {
  build: FileRef;
  root: FileRef;
  log: App["log"];
};

type Export = Init & {
  // a build fetches its own server; tests pass a stand-in
  fetcher?: Fetcher;
};

type Write = Init & {
  fetcher: Fetcher;
  server: ServeApp;
};

const navigation_file = "primate-navigation.json";

function unbuilt(file: FileRef) {
  return error.template`no ${file.path} to export, build the server first`;
}

const errors = error.coded({ unbuilt });

function canonical(id: string) {
  const segments = id.split("/")
    .filter(Boolean)
    .filter(segment => !segment.startsWith("(") && !segment.startsWith("+"));

  if (segments.at(-1) === "index") {
    segments.pop();
  }

  return `/${segments.join("/")}`;
}

// Routes with a parameter cannot be rendered without a value for it, and
// methods other than GET have nothing to prerender.
function prerenderable(metadata: ServeApp["route_metadata"]) {
  return Object.entries(metadata)
    .filter(([, methods]) => "get" in methods)
    .map(([id]) => canonical(id))
    .filter(path => !path.split("/").some(segment => segment.startsWith("[")));
}

function page_file(directory: FileRef, path: string) {
  const relative = path.replace(/^\/+/, "");

  return relative === ""
    ? directory.join("index.html")
    : directory.join(relative, "index.html");
}

async function navigation_payload({ base, path, fetcher }: {
  base: URL;
  path: string;
  fetcher: Fetcher;
}) {
  const response = await fetcher(new URL(path, base), {
    headers: { Accept: "application/json", "Primate-Navigation": "true" },
  });

  const type = response.headers.get("content-type") ?? "";

  if (!response.ok || !type.includes("json")) {
    return undefined;
  }

  return await response.json();
}

async function write_page({ directory, navigation, base, path, fetcher }: {
  directory: FileRef;
  navigation: Record<string, unknown>;
  base: URL;
  path: string;
  fetcher: Fetcher;
}) {
  const response = await fetcher(new URL(path, base));

  if (!response.ok) {
    return `skipped ${path}, the server answered ${response.status}`;
  }

  // an offline app ships the pages it renders; a GET route that answers
  // something other than HTML (an API route, say) is not a page, and its
  // response must not end up in a distributable bundle
  const type = response.headers.get("content-type") ?? "";

  if (!type.includes("text/html")) {
    const answered = type === "" ? "no content type" : type;

    return `skipped ${path}, the server answered ${answered}`;
  }

  const file = page_file(directory, path);

  await file.directory.createDirectory();
  await file.write(response);

  const payload = await navigation_payload({ base, path, fetcher });

  if (is.defined(payload)) {
    navigation[path] = payload;
  }

  return `wrote ${path}`;
}

// The client build and the project's `static` directory are what the server
// hands out at runtime, in that order of precedence. Copying both directories
// carries every emitted client asset, including the images and fonts the
// production `server.assets` list leaves out.
async function copy_directory({ from, to }: { from: FileRef; to: FileRef }) {
  if (!await from.exists()) {
    return;
  }

  for (const file of await from.files({ recursive: true })) {
    const copy = to.join(file.relativeTo(from));

    await copy.directory.createDirectory();
    await file.copy(copy);
  }
}

async function write({ build, root, server, log, fetcher }: Write) {
  const directory = build.join("static");
  const base = new URL(server.url);
  const navigation: Record<string, unknown> = {};

  await directory.createDirectory();

  for (const path of prerenderable(server.route_metadata)) {
    const wrote = await write_page({
      directory, navigation, base, path, fetcher,
    });

    log.system`${wrote}`;
  }

  await copy_directory({ from: build.join("client"), to: directory });
  await copy_directory({ from: root.join("static"), to: directory });

  const payload = JSON.stringify(navigation, null, 2);

  await directory.join(navigation_file).write(payload);

  return directory;
}

/**
 * Renders every static page of the production build into `build/static`,
 * which is what an offline app ships: prerendered pages, the client build
 * output they reference, and the payload the client router fetches for each
 * page, so navigation keeps working without a server.
 */
async function static_app(init: Export) {
  const entry = init.build.join("server.js");

  if (!await entry.exists()) {
    throw errors.unbuilt(entry);
  }

  const server = await entry.import("default") as ServeApp;

  try {
    return await write({
      ...init,
      server,
      fetcher: init.fetcher ?? fetch,
    });
  } finally {
    server.stop();
  }
}

const exporter = { static_app, navigation_file };

export default exporter;
