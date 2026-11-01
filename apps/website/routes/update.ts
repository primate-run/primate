import updates from "@/config/updates";
import is from "@rcompat/is";
import response from "primate/response";
import route from "primate/route";

const LINE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

export default route({
  get(request) {
    const from = request.query.try("from");
    if (is.undefined(from) || !LINE.test(from)) {
      return response.json({ error: "from must be a release line" }, {
        status: 400,
      });
    }

    const transition = updates.transitions[from];
    if (is.defined(transition)) {
      return response.json({
        current: updates.current,
        to: transition.to,
        todos: transition.todos,
      });
    }
    if (from === updates.current) {
      return response.json({ current: updates.current, to: null, todos: [] });
    }
    return response.json({ error: "unknown release line" }, { status: 404 });
  },
});
