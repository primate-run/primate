import type Asset from "#asset/Asset";
import is from "@rcompat/is";

const app = /^app(?:-[A-Z0-9]+)?\.js$/i;

export default function client_app_asset(asset: Asset, partition?: string) {
  const file = asset.src?.split("/").at(-1);
  return is.defined(file)
    && app.test(file)
    && (is.undefined(partition) || asset.partition === partition);
}
