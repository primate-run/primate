import is from "@rcompat/is";

const global = globalThis;

const last = -1;
const scrollTop = () => global.document.scrollingElement!.scrollTop;
const marker_key = "$$primate_navigation$$";
type Marker = { group: string; path: string; position: number; view: number };
type Movement = {
  direction: "back" | "forward";
  same_group: boolean;
  same_view: boolean;
};

let path = "";
let position = 0;
let view = 0;
let group = "";

function marker(state: unknown): Marker | undefined {
  if (!is.dict(state)) return;
  const value = state[marker_key];
  if (
    !is.dict(value) || !is.string(value.group) || !is.number(value.position) ||
    !is.string(value.path) || !is.number(value.view)
  ) {
    return;
  }
  return value as Marker;
}

function state_with_marker(state: unknown) {
  const navigation = { group, path, position, view };
  return is.dict(state)
    ? { ...state, [marker_key]: navigation }
    : { [marker_key]: navigation };
}

export default {
  same(first: unknown, second: unknown) {
    const a = marker(first);
    const b = marker(second);
    return is.defined(a) && is.defined(b)
      && a.group === b.group
      && a.path === b.path
      && a.position === b.position
      && a.view === b.view;
  },
  matches(state: unknown, snapshot: {
    group: string;
    path: string;
    position: number;
    view: number;
  }) {
    const value = marker(state);
    return is.defined(value)
      && value.group === snapshot.group
      && value.path === snapshot.path
      && value.position === snapshot.position
      && value.view === snapshot.view;
  },
  snapshot() {
    return {
      group,
      path,
      position,
      stored: this.get(),
      view,
    };
  },
  restore(snapshot: {
    group: string;
    path: string;
    position: number;
    stored: unknown;
    view: number;
  }) {
    group = snapshot.group;
    path = snapshot.path;
    position = snapshot.position;
    view = snapshot.view;
    this.set(snapshot.stored);
  },
  group(name: string) {
    group = name;
  },
  mark(name: string) {
    group = name;
    const current = marker(global.history.state);
    if (is.defined(current)) {
      path = current.path;
      position = current.position;
      view = current.view;
      return;
    }
    path = global.location.pathname + global.location.search;
    global.history.replaceState(state_with_marker(global.history.state), "");
  },
  move(state: unknown): Movement | undefined {
    const target = marker(state);
    if (is.undefined(target)
      || (target.position === position && target.group === group)) return;
    const movement: Movement = {
      direction: target.position < position ? "back" : "forward",
      same_group: target.group === group,
      same_view: target.view === view,
    };
    path = target.path;
    position = target.position;
    view = target.view;
    return movement;
  },
  push(state: unknown, url: string, view_changed = true) {
    const target = new URL(url, global.location.href);
    path = target.pathname + target.search;
    position++;
    if (view_changed) view++;
    global.history.pushState(state_with_marker(state), "", url);
  },
  replace(state: unknown, url: string, view_changed = true) {
    const target = new URL(url, global.location.href);
    path = target.pathname + target.search;
    if (view_changed) view++;
    global.history.replaceState(state_with_marker(state), "", url);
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
    return JSON.parse(this.storage.getItem(this.name) as any) ?? [];
  },
  name: "$$primate$$",
  // placing a new item into the history
  new(entry: any) {
    const { stack = [] } = this.get();
    this.set({
      next: [],
      // pushing a new entry invalidates all old and next items
      old: [],
      stack: [...stack, entry],
    });
  },
  peek() {
    return this.get().stack.at(last);
  },
  set(item: any) {
    this.storage.setItem(this.name, JSON.stringify(item));
  },
  storage: global.sessionStorage,
};
