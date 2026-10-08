import type ClientData from "#client/Data";
import type View from "#client/View";
import { DEFERRED_MIME } from "#deferred";
import { is_deferred } from "#response/defer";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

export { DEFERRED_MIME };

type Pending = {
  id: number;
  index: number;
  key: string;
  value: Promise<unknown>;
};

export async function resolve_views(views: View[]) {
  return await Promise.all(views.map(async view => {
    const entries = Object.entries(view.props);
    if (!entries.some(([, value]) => is_deferred(value))) return view;
    return {
      ...view,
      props: Object.fromEntries(await Promise.all(entries.map(async (
        [key, value],
      ) => [
        key,
        is_deferred(value) ? await value : value,
      ]))),
    };
  }));
}

export function split_views(views: View[]) {
  const pending: Pending[] = [];
  let id = 0;
  const ready = views.map((view, index) => {
    const entries = Object.entries(view.props);
    if (!entries.some(([, value]) => is_deferred(value))) return view;
    const next_props = Object.fromEntries(
      entries.map(([key, value]) => {
        if (!is_deferred(value)) return [key, value];
        pending.push({ id, index, key, value });
        id++;
        return [key, null];
      }),
    );
    return { ...view, props: next_props };
  });
  return { pending, views: ready };
}

const encode = (value: unknown) =>
  new TextEncoder().encode(`${JSON.stringify(value)}\n`);

const failure = (error: unknown) => is.error(error)
  ? { message: error.message, name: error.name }
  : { message: String(error), name: "Error" };

export function stream(
  client: ClientData,
  pending: Pending[],
  init: ResponseInit,
) {
  let active = true;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encode({
        type: "view",
        data: client,
        deferred: pending.map(({ id, index, key }) => ({ id, index, key })),
      }));

      let remaining = pending.length;
      const done = () => {
        remaining--;
        if (active && remaining === 0) {
          active = false;
          controller.close();
        }
      };

      for (const { id, value } of pending) {
        value.then(
          result => {
            if (active) {
              try {
                controller.enqueue(encode({
                  type: "resolve", id, value: result,
                }));
              } catch (error) {
                controller.enqueue(encode({
                  type: "reject", id, error: failure(error),
                }));
              }
            }
            done();
          },
          error => {
            if (active) {
              controller.enqueue(encode({
                type: "reject", id, error: failure(error),
              }));
            }
            done();
          },
        );
      }
    },
    cancel() {
      active = false;
    },
  });

  return new Response(body, init);
}

export function props(views: View[], layouts: boolean): Dict | Dict[] {
  return layouts ? views.map(view => view.props) : views[0]!.props;
}
