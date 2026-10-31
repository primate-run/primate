import app from "@/config/app";
import type { Component } from "@primate/markdown";
import response from "primate/response";
import route from "primate/route";

export default route({
  async get(request) {
    const entry = request.path.get("entry");
    const path = `docs/blog/${entry}`;
    const exists = app.views.entries().some(([view]) => view === path);
    if (!exists) return response.error();
    const { html, meta } = app.views.get<Component>(`${path}.md`);

    return response.page({ html, meta });
  },
});
