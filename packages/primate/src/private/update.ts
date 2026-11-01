import is from "@rcompat/is";
import version, { type Version } from "#private/version";

type Update = {
  current: string;
  to: null | string;
  todos: string[];
};

type Fetch = (input: string | URL | Request, init?: RequestInit) =>
  Promise<Response>;

const MAX_RESPONSE_SIZE = 256 * 1024;
const URL = "https://primate.run/update";
const LINE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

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

function parse(value: unknown, from: string): Update {
  if (!is.dict(value)) throw new Error("invalid update response");
  const { current, to, todos } = value;
  if (!line(current) || !(is.null(to) || line(to))
    || !is.array(todos) || !todos.every(safe_text)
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

function render(installed: Version, update: Update) {
  const lines = [
    `Installed: ${installed.raw}`,
    `Current:   ${update.current}`,
    "",
  ];
  if (is.null(update.to)) {
    lines.push("This application is on the current stable release line.");
  } else {
    lines.push(`Next:      ${update.to}`, "", "Upgrade todos:");
    update.todos.forEach((todo, index) => {
      lines.push(`  ${index + 1}. ${todo}`);
    });
  }
  return lines.join("\n");
}

const update = { load, parse, render };

export type { Fetch, Update };
export default update;
