import fs from "@rcompat/fs";
import is from "@rcompat/is";
import SourceMap from "@rcompat/source-map";

export type RequestErrorFrame = {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly function?: string;
};

type ParsedFrame = {
  file: string;
  line: number;
  column: number;
  function?: string;
};

type Options = {
  generated: string;
  map?: SourceMap;
  map_file: string;
  root: string;
};

const stack_frame = /^\s*at\s+(?:(.*?)\s+\()?(.+):(\d+):(\d+)\)?\s*$/;

function file_path(file: string) {
  if (!file.startsWith("file://")) return file;
  try {
    return decodeURIComponent(new URL(file).pathname);
  } catch {
    return file;
  }
}

function parse(line: string): ParsedFrame | undefined {
  const match = line.match(stack_frame);
  if (is.null(match)) return undefined;
  return {
    function: match[1],
    file: file_path(match[2]),
    line: Number(match[3]),
    column: Number(match[4]),
  };
}

function absolute(file: string, base: string) {
  if (file.startsWith("/")) return file;
  try {
    return decodeURIComponent(new URL(file, `file://${base}`).pathname);
  } catch {
    return file;
  }
}

function relative(file: string, root: string) {
  const normalized_file = file.replaceAll("\\", "/");
  const normalized_root = root.replaceAll("\\", "/").replace(/\/$/, "");
  const prefix = `${normalized_root}/`;
  return normalized_file.startsWith(prefix)
    ? normalized_file.slice(prefix.length)
    : undefined;
}

function map_stack(
  stack: string,
  options: Options,
): RequestErrorFrame[] {
  const generated = file_path(options.generated);
  return stack.split("\n").flatMap(line => {
    const parsed = parse(line);
    if (is.undefined(parsed)) return [];

    if (parsed.file.startsWith("primate-app:")) {
      return [{ ...parsed, file: parsed.file.slice("primate-app:".length) }];
    }

    if (parsed.file === generated && is.defined(options.map)) {
      const mapped = options.map.original(parsed.line, parsed.column);
      if (is.undefined(mapped)) return [];
      const file = mapped.source.startsWith("primate-app:")
        ? mapped.source.slice("primate-app:".length)
        : relative(
          absolute(mapped.source, options.map_file),
          options.root,
        );
      if (is.undefined(file)) return [];
      return [{
        file,
        line: mapped.line,
        column: mapped.column,
        ...is.defined(mapped.name)
          ? { function: mapped.name }
          : is.undefined(parsed.function)
            ? {}
            : { function: parsed.function },
      }];
    }

    const file = relative(parsed.file, options.root);
    return is.undefined(file) ? [] : [{ ...parsed, file }];
  });
}

async function load_map(path: string) {
  return new SourceMap(await fs.ref(path).text());
}

function error_stack(cause: unknown) {
  if (!is.object(cause)) return undefined;
  try {
    if (!("stack" in cause)) return undefined;
    const stack = cause.stack;
    return is.string(stack) ? stack : undefined;
  } catch {
    // Thrown values may expose hostile properties or proxy traps.
    return undefined;
  }
}

const frames = { error_stack, load_map, map_stack };

export default frames;
