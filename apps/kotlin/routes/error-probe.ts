import error_probe from "@/config/error-probe";
import route from "primate/route";

export default route({
  get(request) {
    return { message: error_probe.read(request.query.get("scope")) };
  },
});
