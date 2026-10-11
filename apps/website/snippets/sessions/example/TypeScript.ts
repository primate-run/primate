import p from "pema";
import session from "primate/session";

// shape of session data
const SessionData = p({
  userId: p.uint,
  lastActivity: p.date.now(),
});

// export configuration
export default session({
  cookie: {
    name: "sid",
    sameSite: "Strict",
  },
  schema: SessionData,
});
