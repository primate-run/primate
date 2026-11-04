import db_storage from "#db/storage";
import E from "#errors";
import type SessionHandle from "#session/SessionHandle";
import session_storage from "#session/storage";
import is from "@rcompat/is";

/** Capture the request session and transaction scopes for WASM calls. */
export default function bind() {
  const session = session_storage<unknown>().getStore();
  if (is.undefined(session)) throw E.session_handle_unavailable();
  const scopes = db_storage.getStore();
  const run = <T>(call: (handle: SessionHandle<unknown>) => T) =>
    db_storage.run(scopes ?? new Map(), () => call(session));

  return {
    get id() { return session.id; },
    get exists() { return session.exists; },
    create(data: unknown) { return run(handle => handle.create(data)); },
    get() { return run(handle => handle.get()); },
    try() { return run(handle => handle.try()); },
    set(data: unknown) { return run(handle => handle.set(data)); },
    destroy() { return run(handle => handle.destroy()); },
  };
}
