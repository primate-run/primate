import resvg from "@resvg/resvg-js";
import response from "primate/response";
import route from "primate/route";

// Render during module evaluation too: the build-time route check must load
// the real native binding, without needing to invoke the request handler.
const image = new resvg.Resvg(
  '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3">'
    + '<rect width="2" height="3" fill="red"/></svg>',
).render().asPng();

export default route({
  get: () => response.binary(new Blob([new Uint8Array(image)], {
    type: "image/png",
  })),
});
