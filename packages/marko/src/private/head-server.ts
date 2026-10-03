import { attribute, server_id } from "#head";
import is from "@rcompat/is";

const names = "title|meta|link|style|script|base";
const template = new RegExp(
  `(<template(?=[^>]*\\b${attribute}(?:=|[\\s>]))[^>]*>)`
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

const validate = (html: string) => {
  const inspect = html.replace(protected_content, match => {
    const name = match.slice(1).match(/^[a-z]+/iu)?.[0] ?? "";
    return `<${name}></${name}>`;
  });
  for (const match of inspect.matchAll(tag)) {
    const name = match.groups?.name.toLowerCase();
    if (is.defined(name) && !names.split("|").includes(name)) {
      throw new Error(`Head may not contain <${name}>`);
    }
  }
  const text = html.replace(protected_content, "")
    .replace(title_block, "")
    .replace(void_element, "")
    .replace(comment, "")
    .trim();
  if (text !== "") throw new Error("Head may only contain head elements");
};

const mark = (html: string) => {
  const protecteds: string[] = [];
  const masked = html.replace(protected_content, value => {
    protecteds.push(value);
    return `\0${protecteds.length - 1}\0`;
  });
  return masked.replace(opening, match =>
    `${match} ${attribute}="${server_id}"`)
    .replaceAll(/\0(?<index>\d+)\0/gu, (_match, index: string) =>
      protecteds[Number(index)].replace(first_opening, match =>
        `${match} ${attribute}="${server_id}"`));
};

export default function extract_head(body: string) {
  const masked = body.replace(protected_content, value =>
    " ".repeat(value.length));
  const heads = [...masked.matchAll(template)].map(match => {
    const start = match.index + match[1].length;
    return body.slice(start, start + match[2].length);
  });
  for (const head of heads) validate(head);
  const titles = heads.flatMap(head =>
    [...head.matchAll(/<title(?=[\s>])/giu)]);
  if (titles.length > 1) {
    throw new Error("May only contain one <title> across component hierarchy");
  }
  const head = mark(heads.join("\n"));
  return { body, head };
}
