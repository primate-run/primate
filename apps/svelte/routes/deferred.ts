import response from "primate/response";
import route from "primate/route";

export default route({
  get() {
    const later = new Promise<string>(resolve => {
      setTimeout(() => resolve("ready"), 500);
    });
    return response.page({ later: response.defer(later) });
  },
});
