import type Font from "#asset/Font";
import type Script from "#asset/Script";
import type Style from "#asset/Style";
import dict from "@rcompat/dict";
import type { Dict } from "@rcompat/type";
import is from "@rcompat/is";

const attribute = (attributes: Dict<string>) => dict.empty(attributes)
  ? ""
  : " ".concat(Object.entries(attributes)
    .map(([key, value]) => `${key}="${value}"`).join(" "))
  ;
const tag = (name: string, { attributes = {}, close = true, code = "" }) =>
  `<${name}${attribute(attributes)}${close ? `>${code}</${name}>` : "/>"}`;
const nctag = (name: string, properties: Dict) =>
  tag(name, { ...properties, close: false });

export default {
  font({
    as = "font",
    crossorigin = "true",
    href,
    rel = "preload",
    type }: Font) {
    return nctag("link", { attributes: { as, crossorigin, href, rel, type } });
  },
  modulepreload({ href, integrity }: { href: string; integrity: string }) {
    return nctag("link", {
      attributes: { href, integrity, rel: "modulepreload" },
    });
  },
  // inline: <script type integrity>...</script>
  // outline: <script type integrity src></script>
  script({ code, id, inline, integrity, src, type }: Script) {
    return inline
      ? is.undefined(id)
        ? tag("script", { attributes: { integrity, type }, code })
        : tag("script", { attributes: { id, integrity, type }, code })
      : tag("script", { attributes: { integrity, src, type } });
  },
  // inline: <style>...</style>
  // outline: <link rel="stylesheet" href />
  style({ code, href, inline }: Style) {
    return inline
      ? tag("style", { code })
      : nctag("link", { attributes: { href, rel: "stylesheet" } });
  },
};
