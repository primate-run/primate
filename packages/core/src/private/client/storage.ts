import is from "@rcompat/is";

const global = globalThis;

const last = -1;
const scrollTop = () => global.document.scrollingElement!.scrollTop;
const marker_key = "$$primate_navigation$$";
type Marker = {
  entry: string;
  partition: string;
  path: string;
  position: number;
  view: number;
};
type Movement = {
  direction: "back" | "forward";
  same_partition: boolean;
  same_view: boolean;
};

let path = "";
let position = 0;
let view = 0;
let partition = "";
let entry: string = crypto.randomUUID();
const entries = new Map<number, string>();
const states = new Map<string, { partition: string; value: unknown }>();

function marker(state: unknown): Marker | undefined {
  if (!is.dict(state)) return;
  const value = state[marker_key];
  if (
    !is.dict(value)
    || !is.string(value.entry)
    || !is.string(value.partition)
    || !is.number(value.position)
    || !is.string(value.path)
    || !is.number(value.view)
  ) {
    return;
  }
  return value as Marker;
}

function state_with_marker() {
  const navigation = { entry, partition, path, position, view };
  return { [marker_key]: navigation };
}

function new_entry(state: unknown) {
  entry = crypto.randomUUID();
  entries.set(position, entry);
  if (is.defined(state)) states.set(entry, { partition, value: state });
}

function discard_forward_entries() {
  for (const [index, id] of entries) {
    if (index <= position) continue;
    entries.delete(index);
    states.delete(id);
  }
}

export default {
  same(first: unknown, second: unknown) {
    const a = marker(first);
    const b = marker(second);
    return is.defined(a) && is.defined(b)
      && a.partition === b.partition
      && a.entry === b.entry
      && a.path === b.path
      && a.position === b.position
      && a.view === b.view;
  },
  matches(state: unknown, snapshot: {
    entry: string;
    partition: string;
    path: string;
    position: number;
    view: number;
  }) {
    const value = marker(state);
    return is.defined(value)
      && value.partition === snapshot.partition
      && value.entry === snapshot.entry
      && value.path === snapshot.path
      && value.position === snapshot.position
      && value.view === snapshot.view;
  },
  snapshot() {
    return {
      partition,
      entry,
      path,
      position,
      stored: this.get(),
      view,
    };
  },
  restore(snapshot: {
    partition: string;
    entry: string;
    path: string;
    position: number;
    stored: unknown;
    view: number;
  }) {
    partition = snapshot.partition;
    entry = snapshot.entry;
    path = snapshot.path;
    position = snapshot.position;
    view = snapshot.view;
    this.set(snapshot.stored);
  },
  partition(name: string) {
    partition = name;
  },
  mark(name: string) {
    partition = name;
    const current = marker(global.history.state);
    if (is.defined(current)) {
      entry = current.entry;
      entries.set(current.position, entry);
      path = current.path;
      position = current.position;
      view = current.view;
      return;
    }
    path = global.location.pathname + global.location.search;
    entries.set(position, entry);
    global.history.replaceState(state_with_marker(), "");
  },
  move(state: unknown): Movement | undefined {
    const target = marker(state);
    if (is.undefined(target)
      || (target.position === position && target.partition === partition)) {
      return;
    }
    const movement: Movement = {
      direction: target.position < position ? "back" : "forward",
      same_partition: target.partition === partition,
      same_view: target.view === view,
    };
    path = target.path;
    position = target.position;
    view = target.view;
    entry = target.entry;
    entries.set(position, entry);
    return movement;
  },
  push(state: unknown, url: string, view_changed = true) {
    const target = new URL(url, global.location.href);
    path = target.pathname + target.search;
    discard_forward_entries();
    position++;
    if (view_changed) view++;
    new_entry(state);
    global.history.pushState(state_with_marker(), "", url);
  },
  replace(state: unknown, url: string, view_changed = true) {
    const target = new URL(url, global.location.href);
    path = target.pathname + target.search;
    if (view_changed) view++;
    states.delete(entry);
    new_entry(state);
    global.history.replaceState(state_with_marker(), "", url);
  },
  state(value?: unknown) {
    const history = Reflect.get(global, "history") as History | undefined;
    const target = marker(is.undefined(value) ? history?.state : value);
    if (is.undefined(target) || target.partition !== partition) return;
    const entry_state = states.get(target.entry);
    return is.undefined(entry_state) || entry_state.partition !== partition
      ? undefined
      : globalThis.structuredClone(entry_state.value);
  },
  // going back in the history
  back() {
    const { next = [], old = [], stack = [] } = this.get();
    const top = stack.at(last);

    this.set({
      // place the current scrolling state in next
      next: [...next, { scrollTop: scrollTop() }],
      // add the top of the stack to old
      old: [...old, top],
      // remove top of stack
      stack: stack.slice(0, last),
    });

    return top;
  },
  // going forward in the history
  forward() {
    const { next = [], old = [], stack = [] } = this.get();

    this.set({
      // remove top of next
      next: next.slice(0, last),
      // remove top of old
      old: old.slice(0, last),
      // add the top of old to stack, with current scrollTop
      stack: [...stack, { ...old.at(last), scrollTop: scrollTop() }],
    });

    return next.at(last);
  },
  get() {
    return JSON.parse(this.storage.getItem(this.name) as any) ?? {};
  },
  name: "$$primate$$",
  // placing a new item into the history
  new(history_entry: any) {
    const { stack = [] } = this.get();
    this.set({
      next: [],
      // pushing a new entry invalidates all old and next items
      old: [],
      stack: [...stack, history_entry],
    });
  },
  peek() {
    return this.get().stack?.at(last);
  },
  set(item: any) {
    this.storage.setItem(this.name, JSON.stringify(item));
  },
  storage: global.sessionStorage,
};
