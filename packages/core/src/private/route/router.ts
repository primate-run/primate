import E from "#errors";
import canonical from "#route/canonical";
import body_limits from "#request/body-limits";
import group from "#route/group";
import type RequestHook from "#module/RequestHook";
import type RouteHandler from "#route/Handler";
import type RouteOptions from "#route/Options";
import type RoutePath from "#route/Path";
import assert from "@rcompat/assert";
import type { Method } from "@rcompat/http";
import type { Dict } from "@rcompat/type";
import is from "@rcompat/is";

function is_hook_file(p: string) {
  const basename = canonical(p.split("/").at(-1) ?? p);
  return basename === "+hook" || basename.startsWith("+hook.");
}

class Router {
  #routes: Dict<RoutePath> = {};
  #hooks: Dict<RequestHook[]> = {};

  add(
    path: string,
    method: Method,
    handler: RouteHandler,
    options?: RouteOptions,
  ) {
    assert.string(path);
    assert.string(method);
    assert.function(handler);
    assert.maybe.dict(options);

    if (is_hook_file(path)) throw E.hook_route_functions_not_allowed(path);

    if (is.defined(options?.limit) && !body_limits.valid(options.limit)) {
      throw E.build_invalid_body_limit();
    }

    if (is.defined(options?.path)) {
      const declared = Object.keys(options.path.properties);
      const expected = [...path.matchAll(/\[([^\]]+)\]/g)]
        .map(m => m[1].replace(/^(?:\[|\.)+/, ""));
      const missing = expected.filter(k => !declared.includes(k));
      const extra = declared.filter(k => !expected.includes(k));
      if (missing.length > 0 || extra.length > 0) {
        throw E.build_path_schema_mismatch(
          group.route_id(path), method, expected, declared);
      }
    }

    if (is.defined(options?.query)) {
      const keys = Object.keys(options.query.properties);
      const by_case = Map.groupBy(keys, key => key.toLowerCase());
      const collisions = [...by_case.values()]
        .filter(colliding => colliding.length > 1);
      if (collisions.length > 0) {
        throw E.build_query_schema_key_collision(
          group.route_id(path),
          method,
          collisions.flat(),
        );
      }
    }

    if (!(path in this.#routes)) this.#routes[path] = {};
    this.#routes[path][method] = { handler, options: options ?? {} };
  }

  setHook(path: string, fn: RequestHook) {
    assert.string(path);
    assert.function(fn);

    if (!is_hook_file(path)) throw E.hook_not_allowed(path);
    this.#hooks[path] = [fn];
  }

  getHooks(path: string) {
    return [...(this.#hooks[path] ?? [])];
  }

  verifyHook(path: string) {
    if ((this.#hooks[path] ?? []).length === 0) throw E.hook_unused(path);
  }

  get(path: string) {
    return { ...this.#routes[path] };
  }
}

export default new Router();
