import type Asset from "#asset/Asset";

const app = /^app(?:-[A-Z0-9]+)?\.js$/i;

export default function client_app_asset(asset: Asset, group?: string) {
  const file = asset.src?.split("/").at(-1);
  return file !== undefined
    && app.test(file)
    && (group === undefined || asset.group === group);
}
