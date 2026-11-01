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
  transitions: {},
};

export type { Transition, Updates };
export default updates;
