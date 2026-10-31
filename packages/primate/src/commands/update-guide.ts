import is from "@rcompat/is";
import version, { type Version } from "#commands/update-version";

type Step = {
  text: string;
  commands: string[];
};

type Release = {
  line: string;
  version: string;
};

type Transition = {
  from: string;
  to: Release;
  required: Step[];
  optional: Step[];
  verify: string[];
  documentation: string;
};

type Metadata = {
  schema: 1;
  current: Release;
  transitions: Transition[];
};

type Selection =
  | { status: "current"; current: Release; patch: boolean }
  | { status: "missing"; current: Release }
  | { status: "transition"; transition: Transition };

type Fetch = (input: string | URL | Request, init?: RequestInit) =>
  Promise<Response>;

const MAX_METADATA_SIZE = 256 * 1024;
const URL = "https://primate.run/upgrade-guides/v1.json";

function safe_text(value: unknown): value is string {
  if (!is.text(value)) return false;
  return [...value].every(character => {
    const code = character.charCodeAt(0);
    return code > 31 && !(code >= 127 && code <= 159)
      && code !== 0x2028 && code !== 0x2029;
  });
}

function string_list(value: unknown): value is string[] {
  return is.array(value) && value.every(safe_text);
}

function step(value: unknown): value is Step {
  return is.dict(value)
    && safe_text(value.text)
    && string_list(value.commands);
}

function steps(value: unknown): value is Step[] {
  return is.array(value) && value.every(step);
}

function release(value: unknown): value is Release {
  if (!is.dict(value) || !safe_text(value.line)
    || !safe_text(value.version)) return false;

  try {
    const parsed = version.parse(value.version);
    return is.undefined(parsed.prerelease)
      && version.line(parsed) === value.line;
  } catch {
    return false;
  }
}

function transition(value: unknown): value is Transition {
  return is.dict(value)
    && safe_text(value.from)
    && release(value.to)
    && version.adjacent(value.from, value.to.line)
    && steps(value.required)
    && steps(value.optional)
    && string_list(value.verify)
    && safe_text(value.documentation);
}

function parse(value: unknown): Metadata {
  if (!is.dict(value)) throw new Error("invalid upgrade metadata");

  const schema: unknown = value.schema;
  const current: unknown = value.current;
  const transitions: unknown = value.transitions;
  if (schema !== 1 || !release(current) || !is.array(transitions)
    || !transitions.every(transition)) {
    throw new Error("invalid upgrade metadata");
  }

  const parsed = transitions as Transition[];
  const sources = parsed.map(item => item.from);
  if (new Set(sources).size !== sources.length) {
    throw new Error("duplicate upgrade transition");
  }
  const current_version = version.parse(current.version);
  if (parsed.some(item =>
    version.compare(version.parse(item.to.version), current_version) > 0)) {
    throw new Error("upgrade transition targets an unpublished release");
  }

  return { schema, current, transitions: parsed };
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
    throw new Error("could not read the upgrade metadata response");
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
      if (size > MAX_METADATA_SIZE) {
        await cancel(reader);
        throw new Error("upgrade metadata exceeds the size limit");
      }
      text += decoder.decode(chunk.value, { stream: true });
      chunk = await read_chunk(reader);
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

async function load(fetcher: Fetch = globalThis.fetch): Promise<Metadata> {
  let response: Response;
  try {
    response = await fetcher(URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new Error(`could not fetch upgrade metadata from ${URL}`);
  }

  if (!response.ok) {
    throw new Error(
      `upgrade metadata request failed with HTTP ${response.status}`,
    );
  }

  const text = await read(response);

  try {
    return parse(JSON.parse(text));
  } catch {
    throw new Error("upgrade metadata is malformed or incompatible");
  }
}

function select(metadata: Metadata, installed: Version): Selection {
  const installed_line = version.line(installed);
  const found = metadata.transitions.find(item => item.from === installed_line);
  if (is.defined(found)) return { status: "transition", transition: found };

  if (installed_line === metadata.current.line) {
    const current = version.parse(metadata.current.version);
    return {
      status: "current",
      current: metadata.current,
      patch: version.compare(installed, current) < 0,
    };
  }

  return { status: "missing", current: metadata.current };
}

function render_steps(title: string, items: Step[]) {
  if (items.length === 0) return [];

  const lines = ["", `${title}:`];
  items.forEach((item, index) => {
    lines.push(`  ${index + 1}. ${item.text}`);
    item.commands.forEach(command => lines.push(`     $ ${command}`));
  });
  return lines;
}

function render(installed: Version, selection: Selection) {
  const lines = [`Installed: ${installed.raw}`];

  if (selection.status === "missing") {
    lines.push(`Current:   ${selection.current.version}`, "",
      "No upgrade guide is available for release line "
        + `${version.line(installed)}.`,
      "This does not mean that no migration is required.");
    return lines.join("\n");
  }

  if (selection.status === "current") {
    lines.push(`Current:   ${selection.current.version}`, "");
    const patch = `A same-line patch update to ${selection.current.version} `
      + "is available. Use your package manager to update within release line "
      + `${selection.current.line}.`;
    lines.push(selection.patch
      ? patch
      : "This application is on the current stable release line.");
    return lines.join("\n");
  }

  const selected = selection.transition;
  lines.push(`Next:      ${selected.to.version}`,
    `Guide:     ${selected.documentation}`);
  lines.push(...render_steps("Required changes", selected.required));
  lines.push(...render_steps("Optional recommendations", selected.optional));
  if (selected.verify.length > 0) {
    lines.push("", "Verify:",
      ...selected.verify.map(command => `  $ ${command}`));
  }
  return lines.join("\n");
}

const guide = { load, parse, render, select };

export type { Fetch, Metadata, Selection, Step, Transition };
export default guide;
