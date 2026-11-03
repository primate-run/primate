import app from "@/config/app";
import type { Component } from "@primate/markdown";
import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    const { html, toc } = app.views.get<Component>("docs/api/index.md");

    return response.page({ content: html, path: "/", toc });
  },
});
