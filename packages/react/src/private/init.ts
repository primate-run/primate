import type { Init } from "@primate/core/frontend";
import type { Dict } from "@rcompat/type";
import {
  createElement,
  type FunctionComponent,
  type ReactElement,
} from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

const module: Init<FunctionComponent<Dict>> = {
  name: "react",
  extensions: [".jsx", ".tsx"],
  layouts: true,
  client: true,
  render(view, props) {
    const heads: ReactElement[] = [];
    const push_heads = (sub_heads: ReactElement[]) => {
      heads.push(...sub_heads);
    };
    const body = renderToString(createElement(view,
      { ...props, push_heads }));

    if (heads.filter(head => head.type === "title").length > 1) {
      const error = "May only contain one <title> across component hierarchy";
      throw new Error(error);
    }
    const head = heads.map(element => renderToStaticMarkup(element)).join("\n");

    return { body, head };
  },
};

export default module;
