import type ClientData from "#client/Data";
import { set as set_modules } from "#client/modules";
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
  partition?: string;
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
    return data.frontend === state.frontend
      && data.group === state.group
      && data.partition === state.partition;
  },
  compatible(data: ClientData) {
    return data.frontend === state.frontend
      && data.partition === state.partition;
  },
  partition(name?: string) {
    if (is.defined(name)) state.partition = name;
    return state.partition!;
  },
  group(name?: string) {
    state.group = name;
  },
  register(partition: string, mount: Mount) {
    state.mounts.set(partition, mount);
    state.waiters.get(partition)?.();
    state.waiters.delete(partition);
  },
  ready(partition: string) {
    if (state.mounts.has(partition)) return Promise.resolve();
    return new Promise<void>(resolve => state.waiters.set(partition, resolve));
  },
  async dispose() {
    await state.dispose?.();
    state.dispose = undefined;
  },
  async mount(data: ClientData) {
    set_modules(data.modules);
    state.group = data.group;
    state.partition = data.partition;
    const mount = state.mounts.get(data.partition)!;
    await mount({ ...data, ssr: false });
  },
  update(data: any, after?: () => void) {
    set_modules(data.modules);
    state.current!(data, after);
  },
  shallow(url: URL) {
    state.shallow!(url, Object.fromEntries(url.searchParams));
  },
};

export default root;
