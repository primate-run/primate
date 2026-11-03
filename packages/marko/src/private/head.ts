import is from "@rcompat/is";
const attribute = "data-primate-marko-head";
const server_id = "ssr";
const server_attribute = `${attribute}-ssr`;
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

function signature(elements: Element[]) {
  return elements.map(source => {
    const element = source.cloneNode(true) as Element;
    element.removeAttribute(attribute);
    return element.outerHTML;
  }).join("");
}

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

function adopt(container: HTMLTemplateElement, id: string, server: string) {
  clear(id);
  const elements = [
    ...document.head.querySelectorAll(selector(server)),
  ];
  const titles = elements.filter(element => element.tagName === "TITLE");
  const title = titles.at(0);
  const entry: Entry = {
    signature: signature(elements),
    ...is.undefined(title) ? {} : { title: title.textContent },
  };
  const duplicate = [...entries].find(([, other]) =>
    other.signature === entry.signature)?.[0];
  if (is.defined(duplicate)) clear(duplicate);
  elements.forEach(element => element.setAttribute(attribute, id));
  container.removeAttribute(server_attribute);
  entries.set(id, entry);
  apply_title();
}

function render(container: HTMLTemplateElement | HTMLElement, id: string) {
  if (container instanceof HTMLTemplateElement) {
    const server = container.getAttribute(server_attribute);
    if (is.text(server)) {
      adopt(container, id, server);
      return;
    }
  }
  remove(server_id);
  clear(id);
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
    signature: signature(elements),
    ...is.undefined(title) ? {} : { title: title.textContent },
  };
  const duplicate = [...entries].find(([, other]) =>
    other.signature === entry.signature)?.[0];
  if (is.defined(duplicate)) clear(duplicate);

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
  document.head.querySelectorAll(
    `[${attribute}^="${server_id}-"]`,
  ).forEach(element => element.remove());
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

const head = {
  attribute,
  clear,
  initialize,
  render,
  reset,
  server_id,
};

export default head;
