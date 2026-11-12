import cli from "@rcompat/cli";
import is from "@rcompat/is";
import version, { type Version } from "#private/version";

type Todo = {
  packages: string[];
  todo: string;
};

type Update = {
  current: string;
  to: null | string;
  todos: Todo[];
};

type Fetch = (input: string | URL | Request, init?: RequestInit) =>
  Promise<Response>;

const MAX_RESPONSE_SIZE = 256 * 1024;
const URL = "https://primate.run/update";
const LINE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
const PACKAGE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;

function safe_text(value: unknown): value is string {
  if (!is.text(value)) return false;
  return [...value].every(character => {
    const code = character.charCodeAt(0);
    return code > 31 && !(code >= 127 && code <= 159)
      && code !== 0x2028 && code !== 0x2029;
  });
}

function line(value: unknown): value is string {
  return is.text(value) && LINE.test(value);
}

function todo(value: unknown): value is Todo {
  if (!is.dict(value) || !is.array(value.packages)
    || value.packages.length === 0
    || value.packages.every((pkg: unknown) =>
      is.text(pkg) && PACKAGE.test(pkg)) !== true
    || new Set(value.packages).size !== value.packages.length
    || !safe_text(value.todo) || value.todo.trim().length === 0) {
    return false;
  }
  return true;
}

function package_names(manifest: unknown) {
  if (!is.dict(manifest)) throw new Error("invalid application manifest");
  const names = new Set<string>();
  for (const field of ["dependencies", "devDependencies",
    "optionalDependencies", "peerDependencies"]) {
    const dependencies = manifest[field];
    if (is.dict(dependencies)) {
      for (const name of Object.keys(dependencies)) names.add(name);
    }
  }
  return names;
}

function select(update: Update, packages?: ReadonlySet<string>): Update {
  if (is.undefined(packages)) return update;
  return {
    ...update,
    todos: update.todos.filter(item => item.packages.some(pkg =>
      packages.has(pkg))),
  };
}

function parse(value: unknown, from: string): Update {
  if (!is.dict(value)) throw new Error("invalid update response");
  const { current, to, todos } = value;
  if (!line(current) || !(is.null(to) || line(to))
    || !is.array(todos) || !todos.every(todo)
    || is.null(to) && (from !== current || todos.length > 0)
    || !is.null(to) && !version.adjacent(from, to)) {
    throw new Error("invalid update response");
  }
  return { current, to, todos };
}

async function cancel(reader: ReadableStreamDefaultReader<Uint8Array>) {
  try {
    await reader.cancel();
  } catch {
    // Preserve the error that caused cancellation.
  }
}

async function read_chunk(reader: ReadableStreamDefaultReader<Uint8Array>) {
  try {
    return await reader.read();
  } catch {
    await cancel(reader);
    throw new Error("could not read the update response");
  }
}

async function read(response: Response) {
  if (is.null(response.body)) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    let chunk = await read_chunk(reader);
    while (!chunk.done) {
      size += chunk.value.byteLength;
      if (size > MAX_RESPONSE_SIZE) {
        await cancel(reader);
        throw new Error("update response exceeds the size limit");
      }
      text += decoder.decode(chunk.value, { stream: true });
      chunk = await read_chunk(reader);
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function error_message(text: string) {
  try {
    const value: unknown = JSON.parse(text);
    if (is.dict(value) && safe_text(value.error)) return `: ${value.error}`;
  } catch {
    // The HTTP status remains the primary error when JSON is malformed.
  }
  return "";
}

async function load(from: string, fetcher: Fetch = globalThis.fetch) {
  const url = new globalThis.URL(URL);
  url.searchParams.set("from", from);
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new Error(`could not fetch update information from ${url}`);
  }
  const text = await read(response);
  if (!response.ok) {
    throw new Error(`update request failed with HTTP ${response.status}`
      + error_message(text));
  }
  try {
    return parse(JSON.parse(text), from);
  } catch {
    throw new Error("update response is malformed or incompatible");
  }
}

function render(
  installed: Version,
  update: Update,
  color = false,
  packages_filter?: ReadonlySet<string>,
) {
  const lines = [
    `Installed: ${installed.raw}`,
    `Current:   ${update.current}`,
    "",
  ];
  if (is.null(update.to)) {
    lines.push("This application is on the current stable release line.");
  } else {
    lines.push(`Next:      ${update.to}`, "", "Upgrade todos:");
    const groups = new Map<string, string[]>();
    for (const { packages, todo: instruction } of update.todos) {
      for (const pkg of packages) {
        if (!is.undefined(packages_filter) && !packages_filter.has(pkg)) {
          continue;
        }
        const group = groups.get(pkg) ?? [];
        group.push(instruction);
        groups.set(pkg, group);
      }
    }
    if (groups.size === 0) {
      lines.push("", "No upgrade todos for this application's packages.");
    }
    for (const [pkg, instructions] of groups) {
      lines.push("", color ? cli.fg.bold(pkg) : pkg);
      for (const instruction of instructions) {
        const text = color
          ? instruction.replace(/`([^`]+)`/gu,
            (_, code: string) => cli.fg.cyan(code))
          : instruction;
        lines.push(`  - ${text}`);
      }
    }
  }
  return lines.join("\n");
}

const update = { load, package_names, parse, render, select };

export type { Fetch, Todo, Update };
export default update;
