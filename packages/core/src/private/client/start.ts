import type Data from "#client/Data";
import assets from "#client/assets";
import hydration from "#client/hydration";
import modules from "#client/modules";
import root from "#client/root";
import is from "@rcompat/is";

type Frontends = Partial<Record<string, {
  mount(view: string, data: Data): void | Promise<void>;
}>>;

async function start(partition: string, frontends: Frontends) {
  root.register(partition, async (data: Data) => {
    await frontends[data.frontend]?.mount(data.view, data);
  });
  const data = hydration.read();
  if (is.defined(data) && data.partition === partition) {
    modules.set(data.modules);
    await assets.initial(data);
    root.partition(partition);
    root.group(data.group);
    frontends[data.frontend]?.mount(data.view, data);
  }
}

export default start;
