import app from "@/config/app";
import type { Component } from "@primate/markdown";
import is from "@rcompat/is";
import response from "primate/response";
import route from "primate/route";
import changelog from "../../../../../packages/primate/CHANGELOG.md";

export default route({
  get(request) {
    const raw_page = request.path.get("page");
    const page = is.array(raw_page) ? raw_page.join("/") : raw_page;
    const markdown = page.endsWith(".md");
    const id = markdown ? page.slice(0, -".md".length) : page;
    const component = id === "changelog"
      ? changelog as Component
      : app.views.try(`docs/api/${id}.md`) as Component | undefined;
    if (is.undefined(component)) {
      return response.text("Not found", { status: 404 });
    }
    const { html, toc, md } = component;

    if (markdown) return response.text(md);

    return response.page({ content: html, path: "/" + id, toc });
  },
});
