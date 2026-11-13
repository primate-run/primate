import type { FileRef } from "@rcompat/fs";
import runtime from "@rcompat/runtime";
import highlighter from "./highlighter.ts";
import is from "@rcompat/is";

const sorting = [
  "npm",
  "pnpm",
  "nub",
  "Yarn",
  "Node",
  "Deno",
  "Bun",
  "React",
  "Angular",
  "Vue",
  "Svelte",
  "Solid",
  "Marko",
  "TypeScript",
  "JavaScript",
  "Go",
  "Kotlin",
  "Python",
  "Ruby",
  "SQLite",
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "Store",
  "Route",
  "Component",
];

function trim(filename: string) {
  return /^\d-/.test(filename) ? filename.slice(2) : filename;
}

function make_captions(captionline: string) {
  const captions = captionline.split(",").map(p => p.split(":")[0]);
  const filenames = captionline.split(",").map(p => p.split(":")[1]);

  const filename_block = is.defined(filenames[0])
    ? `<span class="filenames">${filenames.map((filename, i) =>
      `<span${i === 0 ? " class='active'" : ""}>${filename}</span>`)
      .join("")}</span>`
    : "";
  const buttons = captions.map((caption, i) => {
    const active = i === 0;
    return `<button type="button" aria-pressed="${active}"
      ${active ? "class='active'" : ""}>${caption}</button>`;
  }).join("");

  return `<span class="captionline">
    <span class="captions">${buttons}</span>${filename_block}</span>`;
}

const toIcon = (id: string) =>
  `<svg class="icon" width="16" height="16"><use href="#${id}"></use></svg>`;

const api_types: Record<string, { href: string; title: string }> = {
  $Set: { href: "#set-t", title: "Fields accepted by Store.update()" },
  Actions: {
    href: "https://js.stdlib.run/api/http#actions",
    title: "WebSocket lifecycle callbacks",
  },
  AllowedFKType: {
    href: "#allowedpktype",
    title: "Pema types allowed for foreign keys",
  },
  AllowedPKType: {
    href: "#allowedpktype",
    title: "Pema types allowed for primary keys",
  },
  BigIntOperators: {
    href: "#where-t",
    title: "Query operators for bigint fields",
  },
  AppFacade: {
    href: "/api/app#appfacade",
    title: "Application configuration and runtime facade",
  },
  AppLogger: {
    href: "/api/app#applogger",
    title: "Application logger",
  },
  ClientMethod: {
    href: "/api/route#clientmethod",
    title: "Browser route method",
  },
  ClientRoute: {
    href: "/api/route#clientroute",
    title: "Browser route interface",
  },
  Dict: {
    href: "https://js.stdlib.run/api/type#dict",
    title: "String-keyed record",
  },
  ConfigInput: {
    href: "/api/app#configinput",
    title: "Application configuration input",
  },
  DB: {
    href: "/api/db#db",
    title: "Database adapter interface",
  },
  ResponseDeferred: {
    href: "/api/response#responsedeferred",
    title: "Immediate or deferred prop value",
  },
  DateOperators: {
    href: "#where-t",
    title: "Query operators for datetime fields",
  },
  FileRef: {
    href: "https://js.stdlib.run/api/fs#fileref",
    title: "Portable filesystem reference",
  },
  ForeignKey: {
    href: "#store-key-foreign",
    title: "Foreign-key schema descriptor",
  },
  InferRecord: { href: "#schema-t", title: "Inferred base record" },
  Init: { href: "#storeinput", title: "Store factory input" },
  Insertable: { href: "#insertable-t", title: "Store insertion input" },
  HookFn: { href: "/api/route#hookfn", title: "Route hook function" },
  I18NConfig: {
    href: "/api/i18n#i18nconfig",
    title: "Internationalization configuration",
  },
  I18NTranslator: {
    href: "/api/i18n#i18ntranslator",
    title: "Typed translation facade",
  },
  JSONValue: {
    href: "https://js.stdlib.run/api/type#jsonvalue",
    title: "JSON-compatible value",
  },
  Module: { href: "/api/module#module", title: "Primate extension module" },
  NavigationOptions: {
    href: "/api/navigate#navigationoptions",
    title: "Client navigation options",
  },
  NavigationEventDetail: {
    href: "/api/navigate#navigationeventdetail",
    title: "Completed navigation details",
  },
  NavigationListener: {
    href: "/api/navigate#navigationlistener",
    title: "Completed navigation listener",
  },
  NavigationSource: {
    href: "/api/navigate#navigationsource",
    title: "Completed navigation source",
  },
  MigrationDeclaration: {
    href: "/api/app#migrationdeclaration",
    title: "Application migration declaration",
  },
  Method: { href: "/api/route#method", title: "Supported HTTP method" },
  ManyRelation: { href: "#relation", title: "To-many relation descriptor" },
  MaybePromise: {
    href: "https://js.stdlib.run/api/type#maybepromise",
    title: "Synchronous or promised value",
  },
  NumberOperators: {
    href: "#where-t",
    title: "Query operators for number fields",
  },
  OneRelation: { href: "#relation", title: "To-one relation descriptor" },
  ObjectType: {
    href: "/docs/pema/objects",
    title: "Pema object schema",
  },
  PKV: { href: "#pkv-t", title: "Store primary-key value" },
  PartialDict: {
    href: "https://js.stdlib.run/api/type#partialdict",
    title: "String-keyed record with optional values",
  },
  PrimaryKey: {
    href: "#store-key-primary",
    title: "Primary-key schema descriptor",
  },
  Projected: { href: "#select-t", title: "Projected record result" },
  QueryOperators: { href: "#where-t", title: "Field query operators" },
  NarrowedRequest: {
    href: "/api/route#narrowedrequest",
    title: "Request narrowed by route schemas",
  },
  RequestMeta: {
    href: "/api/route#requestmeta",
    title: "Browser route request options",
  },
  RequestError: {
    href: "/api/module#requesterror",
    title: "Observed request failure",
  },
  RequestBag: {
    href: "/api/request#requestbag",
    title: "Normalized request value bag",
  },
  RequestBody: {
    href: "/api/request#requestbody",
    title: "Content-type-aware request body",
  },
  RequestFacade: {
    href: "/api/request#requestfacade",
    title: "Application route request",
  },
  RequestView: {
    href: "/api/request#requestview",
    title: "Serializable request view",
  },
  RedirectInit: {
    href: "/api/response#redirectinit",
    title: "Redirect response options",
  },
  RedirectTarget: {
    href: "/api/response#redirecttarget",
    title: "Redirect destination",
  },
  Setup: {
    href: "/api/module#setup",
    title: "Module lifecycle hook registrar",
  },
  ServeApp: {
    href: "/api/response#serveapp",
    title: "Serving application context",
  },
  SessionConfig: {
    href: "/api/session#sessionconfig",
    title: "Session factory configuration",
  },
  SessionFacade: {
    href: "/api/session#sessionfacade",
    title: "Request-scoped session facade",
  },
  SSESource: {
    href: "/api/response#ssesource",
    title: "Server-sent event stream controller",
  },
  Relation: { href: "#relation", title: "Store relation descriptor" },
  EventChannel: {
    href: "/api/events#eventchannel",
    title: "Keyed in-memory event channel",
  },
  RestoreState: {
    href: "/api/i18n#restorestate",
    title: "Client locale restoration state",
  },
  ResponseLike: {
    href: "/api/route#responselike",
    title: "Value accepted from a route handler",
  },
  ResponseFunction: {
    href: "/api/response#responsefunction",
    title: "Deferred server response builder",
  },
  RouteHandler: {
    href: "/api/route#routehandler",
    title: "Route handler function",
  },
  RouteHandlers: {
    href: "/api/route#routehandlers",
    title: "HTTP method handler map",
  },
  RouteMethod: {
    href: "/api/route#routemethod",
    title: "Normalized route method",
  },
  RouteMethodWithResult: {
    href: "/api/route#routemethod",
    title: "Normalized route method with inferred page props",
  },
  RouteOptions: {
    href: "/api/route#routeoptions",
    title: "Route validation and content options",
  },
  Routes: { href: "/api/route#routes", title: "Normalized route export" },
  Schema: { href: "#schema-t", title: "Complete parsed store record" },
  Select: { href: "#select-t", title: "Selected record fields" },
  SelectKey: { href: "#select-t", title: "Selectable record field" },
  Sort: { href: "#select-t", title: "Record sort order" },
  Store: {
    href: "/api/store#store-type",
    title: "Database-backed Store type",
  },
  StoreField: { href: "#storeinput", title: "Store schema field" },
  StoreInput: { href: "#storeinput", title: "Store schema input" },
  Streamable: {
    href: "https://js.stdlib.run/api/fs#streamable",
    title: "Readable stream source",
  },
  TestApp: {
    href: "/api/test#testapp",
    title: "In-process test application",
  },
  StringOperators: {
    href: "#where-t",
    title: "Query operators for string fields",
  },
  Where: { href: "#where-t", title: "Store query conditions" },
  WithInput: { href: "#withinput-r", title: "Relation loading input" },
  WithQuery: { href: "#withquery", title: "Related-record query" },
  WithResult: {
    href: "/api/route#withresult",
    title: "Handler with route options",
  },
  ViewBag: {
    href: "/api/app#viewbag",
    title: "Loaded server view registry",
  },
  ViewOptions: {
    href: "/api/response#viewoptions",
    title: "View rendering and response options",
  },
  ValidStatus: {
    href: "https://js.stdlib.run/api/http#validstatus",
    title: "HTTP status code",
  },
};

function escape_html(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escape_regexp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function link_api_types(highlighted: string) {
  const names = Object.keys(api_types).toSorted((a, b) => b.length - a.length);
  const pattern = new RegExp(
    `(^|[^\\w$])(${names.map(escape_regexp).join("|")})(?![\\w$])`,
    "g",
  );

  return highlighted.replace(/>([^<]+)</g, (_match, text: string) => {
    const linked = text.replace(pattern, (_token, prefix, name: string) => {
      const reference = api_types[name];
      const href = escape_html(reference.href);
      const title = escape_html(reference.title);
      return `${prefix}<a class="api-type" href="${href}" title="${title}">`
        + `${escape_html(name)}</a>`;
    });
    return `>${linked}<`;
  });
}

const api_functions = new Set([
  "app", "navigate", "route", "session", "store", "test",
]);

function api_imports(code: string, page: string) {
  const links: { name: string; href: string; marker: string }[] = [];
  const marked = code.replace(
    /\b(import\s+(?:type\s+)?)([\s\S]*?)(\s+from\s+["'][^"']+["'];?)/g,
    (_match, start: string, bindings: string, end: string) => {
      const linked = bindings.replace(/\b[A-Za-z_$][\w$]*\b/g, name => {
        const href = api_functions.has(name)
          ? `#${name}`
          : Object.hasOwn(api_types, name) ? api_types[name].href : undefined;
        if (!is.defined(href)) return name;

        const marker = `APIIMPORTLINK${links.length}TOKEN`;
        links.push({ name, href: href.replace(`${page}#`, "#"), marker });
        return marker;
      });
      return start + linked + end;
    },
  );
  return { links, marked };
}

function link_api_imports(
  highlighted: string,
  links: ReturnType<typeof api_imports>["links"],
) {
  for (const { name, href, marker } of links) {
    highlighted = highlighted.replace(marker,
      `<a class="api-type" href="${escape_html(href)}">`
      + `${escape_html(name)}</a>`);
  }
  return highlighted;
}

export default {
  marked: {
    hooks: {
      postprocess(html: string) {
        return html.replaceAll(
          /!!!\s*([a-zA-Z0-9_-]+)?\n([\s\S]*?)\n!!!/g,
          (_, icon, content) => {
            const iconHtml = icon ? toIcon(icon) : "";
            return `<div class="box">${iconHtml}${content.trim()}</div>`;
          },
        )
          .replaceAll("✓", toIcon("check"))
          .replaceAll("✗", toIcon("x2"));
      },
      preprocess(html: string) {
        return html.replaceAll(/%%%(.*?)\n(.*?)%%%/gus, (_, p1, p2) => {
          const t = (p2 as string)
            .split("\n```")
            .filter((p) => p !== "" && !p.startsWith("\n"))
            .map((p, i) => `<div${i === 0 ? "" : " class='hidden'"}>

\`\`\`${p}
\`\`\`

</div>`).join("");
          return `<div class="tabbed">${make_captions(p1)}<span class="tabs">${t}</span></div>`;
        });
      },
    },
    renderer: {
      code(token: { lang?: string; text: string }) {
        const options = token.lang?.split(/\s+/) ?? [];
        const lang = options[0] ?? "text";
        const import_page = options
          .find(option => option.startsWith("api-imports="))
          ?.slice("api-imports=".length);
        const imports = is.defined(import_page)
          ? api_imports(token.text, import_page)
          : null;
        let value = highlighter.codeToHtml(imports?.marked ?? token.text, {
          lang,
          themes: {
            dark: "nord",
            light: "nord",
          },
        });
        if (!is.null(imports)) value = link_api_imports(value, imports.links);
        if (options.includes("api-types")) value = link_api_types(value);
        const clipboard = `
          <div class="to-clipboard">
            <svg class="copy" width="16" height="16">
              <use href="#copy" />
            </svg>
            <svg class="check" width="16" height="16">
              <use href="#check" />
            </svg>
          </div>

        `;
        return `${clipboard}${value}`;
      },
      heading(token: { depth: number; text: string }) {
        const level = token.depth;
        const text = token.text;

        const name = token.text.toLowerCase()
          .replaceAll(/[?{}%`]/gu, "")
          .replace(/[^\w]+/gu, "-")
          .replace(/^-+|-+$/g, "");

        const deeplink = `
          <a class="deeplink" href="#${name}">
            <svg class="icon" width="16" height="16">
              <use href="#hash" />
            </svg>
          </a>
        `;

        return `
          <h${level} id="${name}">
            ${text.replace(/`([^`]+)`/g, "<code>$1</code>")}
            ${level !== 1 ? deeplink : ""}
          </h${level}>
        `;
      },
    },
  },
  async pretransform(text: string) {
    const externals = /\[s=([^\]]+)\]/g;
    const replacements = [];

    let match;
    while (!is.null(match = externals.exec(text))) {
      const [fullMatch, folder] = match;
      replacements.push({ folder, fullMatch });
    }

    if (replacements.length === 0) {
      return text;
    }

    let replaced = text;
    let replacement: string;

    for (const { folder, fullMatch } of replacements) {
      const files = await (await runtime.projectRoot())
        .join("snippets", folder)
        .files({ recursive: true });
      const has_tabs = files.length > 1;

      replacement = has_tabs ? "%%% " : "";

      const [filenamer] = files.filter(file => file.name === "filename.ts");
      const has_filename = is.defined(filenamer);
      const to_filename = has_filename
        ? await filenamer.import("default")
        : () => "";

      const snippets = files
        .filter(file => file.name !== "filename.ts")
        .toSorted((a, b) =>
          sorting.indexOf(a.core) < sorting.indexOf(b.core) ? -1 : 1);

      if (has_tabs) {
        replacement += snippets
          .map(file =>
            trim(file.name.slice(0, -file.fullExtension.length))
            + (has_filename ? `:${to_filename(file)}` : ""),
          ).join(", ");
        replacement += "\n\n";
      }

      const is_sh = (file: FileRef) => file.extension === ".sh" ? "$ " : "";

      for (const file of snippets) {
        if (!has_tabs) {
          replacement += "\n\n";
        }
        replacement += `\`\`\`${file.extension.slice(1)}\n${is_sh(file)}${await file.text()}\`\`\`\n\n`;
      }

      if (has_tabs) {
        replacement += "\n%%%";
      }

      replaced = replaced.replace(fullMatch, replacement);
    }

    return replaced;
  },
};
