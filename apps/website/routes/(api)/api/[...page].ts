import app from "@/config/app";
import type { Component } from "@primate/markdown";
import is from "@rcompat/is";
import response from "primate/response";
import route from "primate/route";
import core_changelog from "../../../../../packages/core/CHANGELOG.md";
import pema_changelog from "../../../../../packages/pema/CHANGELOG.md";
import primate_changelog from "../../../../../packages/primate/CHANGELOG.md";

const changelogs = new Map<string, Component>([
  ["changelog", primate_changelog as Component],
  ["changelog/core", core_changelog as Component],
  ["changelog/pema", pema_changelog as Component],
]);

export default route({
  get(request) {
    const raw_page = request.path.get("page");
    const page = is.array(raw_page) ? raw_page.join("/") : raw_page;
    const markdown = page.endsWith(".md");
    const id = markdown ? page.slice(0, -".md".length) : page;
    const component = changelogs.get(id)
      ?? app.views.try(`docs/api/${id}.md`) as Component | undefined;
    if (is.undefined(component)) {
      return response.text("Not found", { status: 404 });
    }
    const { html, toc, md } = component;

    if (markdown) return response.text(md);

    return response.page({ content: html, path: "/" + id, toc });
  },
});
