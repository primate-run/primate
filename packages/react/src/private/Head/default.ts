import HeadContext from "#context/head";
import type Child from "#Head/Child";
import React from "react";
import is from "@rcompat/is";

const data_attribute = "data-rh";
const data_ssr = "ssr";
const allowed = ["title", "meta", "style", "meta", "link", "script", "base"];

const render = (maybe_children: React.ReactNode, id: string) => {
  const children = React.Children.toArray(maybe_children);
  const invalid = children.find(child => !React.isValidElement(child)
    || !is.string(child.type)
    || !allowed.includes(child.type));
  if (is.defined(invalid)) {
    const type = React.isValidElement(invalid) ? invalid.type : typeof invalid;
    const bad = is.string(type) ? `<${type}>` : String(type);
    const alloweds = `${allowed.map(tag => `<${tag}>`).join(", ")}`;
    const error = `Head may only contain ${alloweds}, found ${bad}`;
    throw new Error(error);
  }

  const elements = children as Child[];
  const titles = elements.filter(({ type }) => type === "title");
  const others = elements.filter(({ type }) => type !== "title");

  return [
    ...titles,
    ...others.map(other => React.cloneElement(other, {
      [data_attribute]: id,
    })),
  ];
};

const clear = (data_value: string) => {
  const selector = `[${data_attribute}="${data_value}"]`;
  globalThis.document.querySelectorAll(selector).forEach(element => {
    element.remove();
  });
};

const Head = class Head extends React.Component<{ children: React.ReactNode }> {
  declare context: React.ContextType<React.Context<any>>;

  id?: string;
  // clearing after SSR and before root hydration
  static clear(data_value = data_ssr) {
    clear(data_value);
  }

  render() {
    this.context(render(this.props.children, data_ssr));

    // no return, nothing rendered
    return undefined as React.ReactNode;
  }
};

Head.contextType = HeadContext;

export default Head;
