import is from "@rcompat/is";
const attribute = "data-primate-marko-head";
const server_id = "ssr";
const allowed = new Set([
  "BASE",
  "LINK",
  "META",
  "SCRIPT",
  "STYLE",
  "TITLE",
]);

type Entry = {
  signature: string;
  title?: string;
};

const entries = new Map<string, Entry>();
let base_title: string | undefined;

const selector = (id: string) => `[${attribute}="${id}"]`;

function apply_title() {
  const active = [...entries.values()].findLast(entry =>
    is.defined(entry.title));
  document.title = active?.title ?? base_title ?? document.title;
}

function remove(id: string) {
  document.head.querySelectorAll(selector(id)).forEach(element =>
    element.remove());
}

function clear(id: string) {
  remove(id);
  entries.delete(id);
  apply_title();
}

function render(container: HTMLTemplateElement | HTMLElement, id: string) {
  remove(server_id);
  clear(id);
  const signature = container.innerHTML;
  const duplicate = [...entries].find(([, entry]) =>
    entry.signature === signature)?.[0];
  if (is.defined(duplicate)) clear(duplicate);
  const content = container instanceof HTMLTemplateElement
    ? container.content
    : container;
  const elements = [...content.children];
  const invalid = elements.find(element => !allowed.has(element.tagName));
  if (is.defined(invalid)) {
    throw new Error(`Head may not contain <${invalid.tagName.toLowerCase()}>`);
  }
  const text = [...content.childNodes].find(node =>
    node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== "");
  if (is.defined(text)) {
    throw new Error("Head may only contain head elements");
  }

  const titles = elements.filter(element => element.tagName === "TITLE");
  if (titles.length > 1) {
    throw new Error("Head may only contain one <title>");
  }
  const title = titles.at(0);
  if (is.defined(title)
    && [...entries.values()].some(entry => is.defined(entry.title))) {
    throw new Error("May only contain one <title> across component hierarchy");
  }

  const entry: Entry = {
    signature,
    ...is.undefined(title) ? {} : { title: title.textContent },
  };

  for (const source of elements) {
    if (source.tagName === "TITLE") continue;
    const element = source.cloneNode(true) as Element;
    element.setAttribute(attribute, id);
    document.head.append(element);
  }
  if (!(container instanceof HTMLTemplateElement)) {
    elements.forEach(element => element.remove());
  }

  entries.set(id, entry);
  apply_title();
}

function reset() {
  remove(server_id);
  for (const id of [...entries.keys()]) remove(id);
  entries.clear();
  apply_title();
}

function initialize() {
  const fallback = document.querySelector<HTMLTemplateElement>(
    "template[data-primate-title-fallback]",
  );
  base_title ??= fallback?.content.textContent ?? document.title;
}

export { attribute, clear, initialize, render, reset, server_id };
