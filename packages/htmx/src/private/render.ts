import html from "@rcompat/html";
import is from "@rcompat/is";

const TAGS = ["script", "style", "template", "textarea"];
type Dict = Record<string, unknown>;

type Segment = {
  interpolate: boolean;
  value: string;
};

function shield(source: string) {
  const segments: Segment[] = [];
  const tags = TAGS.join("|");
  const re = new RegExp(
    `<(?:${tags})\\b[^>]*>[\\s\\S]*?<\\/(?:${tags})>`,
    "gi",
  );
  let start = 0;

  for (const match of source.matchAll(re)) {
    if (match.index > start) {
      segments.push({
        interpolate: true,
        value: source.slice(start, match.index),
      });
    }
    segments.push({ interpolate: false, value: match[0] });
    start = match.index + match[0].length;
  }

  if (start < source.length) {
    segments.push({ interpolate: true, value: source.slice(start) });
  }
  return segments;
}

function interpolate(template: string, props: Dict) {
  let out = "", i = 0;

  while (i < template.length) {
    const j = template.indexOf("${", i);
    if (j === -1) { out += template.slice(i); break; }
    if (j > 0 && template[j - 1] === "\\") {
      out += template.slice(i, j - 1) + "${";
      i = j + 2;
      continue;
    }
    out += template.slice(i, j);

    let k = j + 2, depth = 1, quote: null | string = null, esc = false;
    while (k < template.length && depth > 0) {
      const ch = template[k++];
      if (!is.null(quote) && quote.length > 0) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === quote) quote = null;
      } else {
        if (ch === "'" || ch === "\"" || ch === "`") quote = ch;
        else if (ch === "{") depth++;
        else if (ch === "}") depth--;
      }
    }
    if (depth > 0) throw new Error("Unbalanced ${...} expression in template");
    const expr = template.slice(j + 2, k - 1);
    const value = Function("p", `with (p) { return (${expr}); }`)(props);
    out += html.escape(String(value));
    i = k;
  }
  return out;
}

export default function render(template: string, props: Dict): string {
  const p = Object.assign(Object.create(null), props);

  return shield(template)
    .map(segment => segment.interpolate
      ? interpolate(segment.value, p)
      : segment.value)
    .join("");
}
