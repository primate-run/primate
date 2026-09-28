import type ClientData from "#client/Data";
import type { Dict } from "@rcompat/type";

export type Updater<T extends Dict> = (json: ClientData<T>, after?: () => void)
  => void;
export type ShallowUpdater = (url: URL, query: Dict<string>) => void;

let current: Updater<any>;
let update_shallow: ShallowUpdater;
let frontend: string;

const root = {
  set(updater: Updater<any>, shallow_updater: ShallowUpdater, name: string) {
    current = updater;
    update_shallow = shallow_updater;
    frontend = name;
  },
  same(data: ClientData) {
    return data.frontend === frontend;
  },
  update(data: any, after?: () => void) {
    current(data, after);
  },
  shallow(url: URL) {
    update_shallow(url, Object.fromEntries(url.searchParams));
  },
};

export default root;
