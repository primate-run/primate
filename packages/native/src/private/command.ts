import error from "@rcompat/error";
import runtime from "@rcompat/runtime";

function unsupported_runtime(name: string) {
  return error.template`unsupported native build runtime ${name}, use Bun`;
}

const errors = error.coded({
  unsupported_runtime,
});

type Init = {
  exe: string;
  files: string[];
  flags: string;
};

export default function(init: Init) {
  if (runtime.name !== "bun") {
    throw errors.unsupported_runtime(runtime.name);
  }

  return `
    bun build \
    ${init.files.map(file => `build/${file}`).join(" ")} \
    --conditions=runtime --compile --minify \
    ${init.flags} \
    --outfile build/${init.exe}
  `;
}