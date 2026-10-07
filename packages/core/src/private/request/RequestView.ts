import type { PartialDict } from "@rcompat/type";
type RequestView = {
  path: PartialDict<string>;
  query: PartialDict<string>;
  url: URL;
};

export type { RequestView as default };
