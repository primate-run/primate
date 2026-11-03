import type ClientData from "#client/Data";
import type View from "#client/View";
import deferred_mime from "#deferred";
import defer from "#response/defer";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

type Pending = {
  id: number;
  index: number;
  key: string;
  value: Promise<unknown>;
};

async function resolve_views(views: View[]) {
  return await Promise.all(views.map(async view => {
    const entries = Object.entries(view.props);
    if (!entries.some(([, value]) => defer.is(value))) return view;
    return {
      ...view,
      props: Object.fromEntries(await Promise.all(entries.map(async (
        [key, value],
      ) => [
        key,
        defer.is(value) ? await value : value,
      ]))),
    };
  }));
}

function split_views(views: View[]) {
  const pending: Pending[] = [];
  let id = 0;
  const ready = views.map((view, index) => {
    const entries = Object.entries(view.props);
    if (!entries.some(([, value]) => defer.is(value))) return view;
    const next_props = Object.fromEntries(
      entries.map(([key, value]) => {
        if (!defer.is(value)) return [key, value];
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

function stream(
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

function props(views: View[], layouts: boolean): Dict | Dict[] {
  return layouts ? views.map(view => view.props) : views[0]!.props;
}

const deferred = {
  MIME: deferred_mime,
  props,
  resolve_views,
  split_views,
  stream,
};

export default deferred;
