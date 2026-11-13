type Transition = {
  to: string;
  todos: { packages: string[]; todo: string }[];
};

type Updates = {
  current: string;
  transitions: Record<string, Transition>;
};

const updates: Updates = {
  current: "0.45",
  transitions: {
    "0.45": {
      to: "0.46",
      todos: [
        {
          packages: ["primate", "@primate/core"],
          todo: "If upgrading from before 0.45.1 and accepting larger bodies, "
            + "raise `http.body.limit` (1 MiB JSON/form/text), "
            + "`http.body.uploadLimit` (16 MiB multipart/blob), or the "
            + "handler's `limit`; oversized buffered bodies return 413.",
        },
        {
          packages: ["primate"],
          todo: "Rename the `primate/navigate` type import `NavigateOptions` "
            + "to `NavigationOptions`.",
        },
        {
          packages: ["primate"],
          todo: "From `primate/response`, rename the `Deferred` type "
            + "to `ResponseDeferred`; import `ServeApp` from "
            + "`primate/serve` instead. For custom frontend integrations, "
            + "import `ViewResponse` from `@primate/core/client`.",
        },
        {
          packages: ["@primate/core"],
          todo: "In `@primate/core/navigate` and `@primate/core/client`, "
            + "rename `NavigateOptions` to `NavigationOptions`; in "
            + "`@primate/core/response`, rename `Deferred` to "
            + "`ResponseDeferred`.",
        },
      ],
    },
    "0.44": {
      to: "0.45",
      todos: [
        {
          packages: ["primate"],
          todo: "Upgrade Node environments to Node.js 26 or later.",
        },
        {
          packages: ["primate"],
          todo: "Move `request.has()`, `try()`, `get()`, `set()`, and "
            + "`delete()` calls to `request.context`.",
        },
        {
          packages: ["primate"],
          todo: "Replace `primate/config` imports with `primate/app`.",
        },
        {
          packages: ["@primate/postgresql"],
          todo: "Replace `db.client.array(values)` with `values` in raw "
            + "postgres.js queries; cast the parameter when its array type "
            + "cannot be inferred (for example, `::int[]`).",
        },
        {
          packages: ["primate"],
          todo: "Replace `import type AppFacade from "
            + "\"primate/AppFacade\"` with "
            + "`import type { AppFacade } from \"primate/app\"`.",
        },
        {
          packages: ["primate"],
          todo: "Await `session.create()`, `get()`, `try()`, `set()`, "
            + "and `destroy()` calls in routes and hooks.",
        },
        {
          packages: ["primate"],
          todo: "Resolve route files that collide after lowercasing their "
            + "URL paths, including case-only and `route/index` duplicates.",
        },
        {
          packages: ["pema"],
          todo: "Replace `.sequence()` Store fields with ordinary unsigned "
            + "fields and supply values yourself; preserve last-issued values "
            + "from `__primate_sequences` when changing allocators.",
        },
        {
          packages: ["@primate/go", "@primate/python", "@primate/ruby"],
          todo: "Replace backend SDK Pema imports and request-bag parsing "
            + "with direct value access and application validation.",
        },
        {
          packages: ["@primate/go"],
          todo: "Upgrade to Go 1.27 or later and move SDK imports and the "
            + "module requirement to `primate.run/go` v0.7.0.",
        },
        {
          packages: ["@primate/go"],
          todo: "Use `session.From(request)` and handle session errors.",
        },
        {
          packages: ["@primate/python"],
          todo: "Upgrade to Python 3.14 or later and `primate-run` 0.7.0.",
        },
        {
          packages: ["@primate/ruby"],
          todo: "Upgrade to Ruby 4.0 or later and `primate-run` 0.7.0.",
        },
      ],
    },
  },
};

export type { Transition, Updates };
export default updates;
