import init from "#init";
import frontend from "@primate/core/frontend";
import hash from "@rcompat/crypto/hash";
import error from "@rcompat/error";
import type { FileRef } from "@rcompat/fs";
import fs from "@rcompat/fs";
import is from "@rcompat/is";

const script_re = /(?<=<script)>(?<code>.*?)(?=<\/script>)/gus;
const webc_class_name_re = /export default class (?<name>.*?) extends/u;

function no_class_name(view: FileRef) {
  return error.template`view at ${view} has no class name`;
}

const errors = error.coded({
  no_class_name,
});

async function normalize(path: string) {
  const file = fs.ref(path);
  const basename = path.slice(0, -file.fullExtension.length);
  return `p_${await hash(`${basename}.webc`)}`;
}

export default frontend({
  ...init,
  compile: {
    client: async (text: string, view: FileRef) => {
      const [script] = [...text.matchAll(script_re)]
        .map(({ groups }) => groups!.code);
      const { name } = script.match(webc_class_name_re)?.groups
        ?? { name: undefined };
      if (is.undefined(name)) throw errors.no_class_name(view);
      const tag = (await normalize(view
        .debase(view.directory, "/").path)).replace("_", "-");
      const js = `${script}
        globalThis.customElements.define("${tag}", ${name});
      `;
      return { js };
    },
    server: (text: string) => {
      const [code] = [...text.matchAll(script_re)]
        .map(({ groups }) => groups!.code);
      return code;
    },
  },
});
