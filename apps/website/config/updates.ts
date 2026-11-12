type Transition = {
  to: string;
  todos: string[];
};

type Updates = {
  current: string;
  transitions: Record<string, Transition>;
};

const updates: Updates = {
  current: "0.44",
  transitions: {
    "0.44": {
      to: "0.45",
      todos: [
        "Upgrade Node environments to Node.js 26 or later.",
        "Move request has/try/get/set/delete calls to request.context; the "
          + "direct methods remain as deprecated aliases.",
        "Replace application configuration imports from primate/config with "
          + "primate/app.",
        "Replace import type AppFacade from primate/AppFacade with "
          + "import type { AppFacade } from primate/app.",
        "Remove backend SDK Pema imports and replace request-bag parsing "
          + "with explicit value access and application validation.",
        "Upgrade Python backend environments to Python 3.14 or later and "
          + "Ruby backend environments to Ruby 4.0 or later.",
        "Upgrade Go backend environments to Go 1.27 or later.",
        "Upgrade Go backend SDK imports and module path to primate.run/go "
          + "v0.7.0; upgrade Python and Ruby primate-run SDKs to 0.7.0.",
        "Await session create/get/try/set/destroy calls in routes and hooks; "
          + "update Go routes to use session.From(request) and handle errors.",
        "Resolve route files that collide after lowercasing their URL paths, "
          + "including case-only and route/index duplicates.",
        "Replace .sequence() Store fields with explicit values before "
          + "upgrading; preserve last-issued high-water marks from "
          + "__primate_sequences, including numbers whose rows were deleted.",
      ],
    },
  },
};

export type { Transition, Updates };
export default updates;
