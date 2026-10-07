import type { Dict } from "@rcompat/type";

type RequestPublic = {
  query: Dict<string>;
  url: URL;
};

export type { RequestPublic as default };
