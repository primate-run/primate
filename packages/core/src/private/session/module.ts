import E from "#errors";
import create from "#module/create";
import type Config from "#session/Config";
import session_response from "#session/response";
import session_schema from "#session/schema";
import SessionHandle from "#session/SessionHandle";
import storage from "#session/storage";
import type Store from "#store/Store";
import is from "@rcompat/is";
import type { Dict } from "@rcompat/type";
import p from "pema";
import type { StoreSchema } from "pema";

type CookieOptions = {
  httpOnly: boolean;
  maxAge?: number;
  path: string;
  sameSite: "Lax" | "None" | "Strict";
  secure: boolean;
};

function cookie(name: string, value: string, options: CookieOptions) {
  const parts = [`${name}=${value}`];
  parts.push(`Path=${options.path}`);
  parts.push(`SameSite=${options.sameSite}`);
  if (is.defined(options.maxAge)) parts.push(`Max-Age=${options.maxAge}`);
  if (options.httpOnly) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

export default function session_module(config: Config) {
  let app_secure: boolean;
  const store: Store<StoreSchema> = config.store;
  const uses_default_store = session_schema.is_default_store(store);

  const props = store.schema.properties;
  if (!("session_id" in props)) throw E.session_missing_id();

  try {
    props.session_id.parse(crypto.randomUUID());
  } catch {
    throw E.session_id_string();
  }

  const session_type = uses_default_store
    ? session_schema.default_data
    : p.omit(store.schema, "id", "session_id");

  return create({
    name: "builtin/session",
    setup({ onServe, onHandle }) {
      onServe(async app => {
        app_secure = app.secure;
        await store.create();
      });

      onHandle(async (request, next) => {
        const { name, secure = app_secure, ...cookie_config } = config.cookie;
        const sid = request.cookies.try(name);
        const existing = is.defined(sid)
          ? await store.first({ where: { session_id: sid } })
          : undefined;
        const session = new SessionHandle<Dict>(
          is.defined(existing) ? sid : undefined,
          store,
          session_type,
          uses_default_store,
        );

        session_response.register(request, response => {
          // Never commit a cookie while the matching database work is pending.
          if (session.pending) return;
          const id = session.id;
          if (sid === id) return;
          if (is.undefined(sid) && is.undefined(id)) return;
          const options: CookieOptions = { ...cookie_config, secure };
          response.headers.append("set-cookie", is.undefined(id)
            ? cookie(name, "", { ...options, maxAge: 0 })
            : cookie(name, id, options));
        });

        return await storage().run(session, () => next(request));
      });
    },
  });
}
