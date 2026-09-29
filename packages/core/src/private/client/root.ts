import type ClientData from "#client/Data";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";

export type Updater<T extends Dict> = (json: ClientData<T>, after?: () => void)
  => void;
export type ShallowUpdater = (url: URL, query: Dict<string>) => void;

type Mount = (data: ClientData) => void | Promise<void>;
type RootState = {
  booted: boolean;
  current?: Updater<any>;
  dispose?: () => void | Promise<void>;
  frontend?: string;
  group?: string;
  mounts: Map<string, Mount>;
  shallow?: ShallowUpdater;
  waiters: Map<string, () => void>;
};

const key = "__primate_client_root__";
const state: RootState = (globalThis as any)[key] ??= {
  booted: false,
  mounts: new Map(),
  waiters: new Map(),
};

const root = {
  boot() {
    if (state.booted) return false;
    state.booted = true;
    return true;
  },
  set(
    updater: Updater<any>,
    shallow_updater: ShallowUpdater,
    name: string,
    dispose?: () => void | Promise<void>,
  ) {
    state.current = updater;
    state.shallow = shallow_updater;
    state.frontend = name;
    state.dispose = dispose;
  },
  same(data: ClientData) {
    return data.frontend === state.frontend && data.group === state.group;
  },
  group(name?: string) {
    if (is.defined(name)) state.group = name;
    return state.group!;
  },
  register(group: string, mount: Mount) {
    state.mounts.set(group, mount);
    state.waiters.get(group)?.();
    state.waiters.delete(group);
  },
  ready(group: string) {
    if (state.mounts.has(group)) return Promise.resolve();
    return new Promise<void>(resolve => state.waiters.set(group, resolve));
  },
  async dispose() {
    await state.dispose?.();
    state.dispose = undefined;
  },
  async mount(data: ClientData) {
    state.group = data.group;
    const mount = state.mounts.get(data.group)!;
    await mount({ ...data, ssr: false });
  },
  update(data: any, after?: () => void) {
    state.current!(data, after);
  },
  shallow(url: URL) {
    state.shallow!(url, Object.fromEntries(url.searchParams));
  },
};

export default root;
