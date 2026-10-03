export default (length: number) => {
  const n = length;
  const body = Array.from({ length: n }, (_, i) => i - 1)
    .reduceRight((child, _, i) => `is.defined(views[${i + 1}])
        ? createElement(views[${i}], props[${i}], ${child})
        : createElement(views[${i}], {
            ...props[${i}],
            key: request.url.pathname + request.url.search,
          })
    `, `createElement(views[${n}], {
      ...props[${n}],
      key: request.url.pathname + request.url.search,
    })`);

  return `
    import { createElement } from "react";
    import HeadContext from "@primate/react/context/head";
    import platform from "@primate/react/platform";
    import { useRequest } from "@primate/react/app";
    import is from "@rcompat/is";

    export default ({ views, props, request, push_heads: value }) => {
      useRequest.set(request);

      const tree = ${body};

      return platform === "browser"
        ? tree
        : createElement(HeadContext.Provider, { value }, tree)
      ;
    }
  `;
};
