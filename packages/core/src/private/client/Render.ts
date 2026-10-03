import type { Dict, MaybePromise } from "@rcompat/type";

type Render<V = unknown> = (
  view: V,
  props: Dict,
  context: { partition: string },
) => MaybePromise<{
  body: string;
  head?: string;
  headers?: Dict<string>;
}>;

export type { Render as default };
