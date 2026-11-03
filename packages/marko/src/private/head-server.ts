import head_module from "#head";
import is from "@rcompat/is";

const server_attribute = `${head_module.attribute}-ssr`;
const names = "title|meta|link|style|script|base";
const template = new RegExp(
  `(<template(?=[^>]*\\b${head_module.attribute}(?:=|[\\s>]))[^>]*>)`
    + "([\\s\\S]*?)<\\/template>",
  "giu",
);
const protected_content =
  /<(?<name>script|style)\b[^>]*>[\s\S]*?<\/\k<name>>/giu;
const title_block = /<title\b[^>]*>[\s\S]*?<\/title>/giu;
const void_element = /<(?:meta|link|base)\b[^>]*\/?>/giu;
const comment = /<!--[\s\S]*?-->/gu;
const tag = /<\/?(?<name>[a-z][\w-]*)\b/giu;
const opening = new RegExp(`<(?<name>${names})(?=[\\s/>])`, "giu");
const first_opening = new RegExp(`^<(?<name>${names})(?=[\\s/>])`, "iu");

function mask_attribute_values(html: string) {
  const masked = html.split("");
  const lower = html.toLowerCase();

  for (let index = 0; index < html.length; index++) {
    if (html.startsWith("<!--", index)) {
      const end = html.indexOf("-->", index + 4);
      index = end === -1 ? html.length : end + 2;
      continue;
    }

    if (html[index] !== "<" || !/[a-z]/iu.test(html[index + 1] ?? "")) {
      continue;
    }

    const name = html.slice(index + 1).match(/^[a-z][\w-]*/iu)?.[0];
    if (!is.defined(name)) continue;

    let quote: "\"" | "'" | undefined;
    let end = index + name.length + 1;
    for (; end < html.length; end++) {
      const character = html[end];
      if (is.defined(quote)) {
        if (character === quote) quote = undefined;
        else masked[end] = " ";
      } else if (character === "\"" || character === "'") {
        quote = character;
      } else if (character === ">") {
        break;
      }
    }
    index = end;

    const raw = name.toLowerCase();
    if (raw !== "script" && raw !== "style") continue;

    let closing = lower.indexOf(`</${raw}`, index + 1);
    while (closing !== -1
      && !/[\s/>]/u.test(html[closing + raw.length + 2] ?? "")) {
      closing = lower.indexOf(`</${raw}`, closing + raw.length + 2);
    }
    if (closing !== -1) index = closing - 1;
  }

  return masked.join("");
}

const validate = (html: string) => {
  const syntax = mask_attribute_values(html);
  const inspect = syntax.replace(protected_content, match => {
    const name = match.slice(1).match(/^[a-z]+/iu)?.[0] ?? "";
    return `<${name}></${name}>`;
  });
  for (const match of inspect.matchAll(tag)) {
    const name = match.groups?.name.toLowerCase();
    if (is.defined(name) && !names.split("|").includes(name)) {
      throw new Error(`Head may not contain <${name}>`);
    }
  }
  const text = syntax.replace(protected_content, "")
    .replace(title_block, "")
    .replace(void_element, "")
    .replace(comment, "")
    .trim();
  if (text !== "") throw new Error("Head may only contain head elements");
};

const mark = (html: string, id: string) => {
  const protecteds: string[] = [];
  const masked = html.replace(protected_content, value => {
    protecteds.push(value);
    return `\0${protecteds.length - 1}\0`;
  });
  const structure = mask_attribute_values(masked);
  let marked = "";
  let offset = 0;
  for (const match of structure.matchAll(opening)) {
    const end = match.index + match[0].length;
    marked += masked.slice(offset, end)
      + ` ${head_module.attribute}="${id}"`;
    offset = end;
  }
  marked += masked.slice(offset);

  return marked
    .replaceAll(/\0(?<index>\d+)\0/gu, (_match, index: string) =>
      protecteds[Number(index)].replace(first_opening, match =>
        `${match} ${head_module.attribute}="${id}"`));
};

export default function extract_head(body: string, csr = true) {
  const masked = body.replace(protected_content, value =>
    " ".repeat(value.length));
  const matches = [...masked.matchAll(template)];
  const heads = matches.map(match => {
    const start = match.index + match[1].length;
    return body.slice(start, start + match[2].length);
  });
  for (const head of heads) validate(head);
  const titles = heads.flatMap(head => {
    const inspect = mask_attribute_values(head)
      .replace(protected_content, "")
      .replace(comment, "");
    return [...inspect.matchAll(/<title(?=[\s>])/giu)];
  });
  if (titles.length > 1) {
    throw new Error("May only contain one <title> across component hierarchy");
  }
  const ids = heads.map((_, index) => `${head_module.server_id}-${index}`);
  const head = csr
    ? heads.map((html, index) => mark(html, ids[index])).join("\n")
    : heads.join("\n");
  let stripped = body;
  for (let index = matches.length - 1; index >= 0; index--) {
    const match = matches[index];
    const start = match.index;
    const end = start + match[0].length;
    const anchor = body.slice(start, start + match[1].length);
    const empty = csr
      ? anchor.replace(
        />$/u,
        ` ${server_attribute}="${ids[index]}">`,
      ) + "</template>"
      : "";
    stripped = stripped.slice(0, start) + empty + stripped.slice(end);
  }
  return { body: stripped, head };
}
