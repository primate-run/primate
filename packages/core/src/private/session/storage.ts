import lazy from "#lazy";
import type SessionHandle from "#session/SessionHandle";
import io from "@rcompat/io";

type Context<T> = InstanceType<typeof io.async.Context<T>>;

const storage = lazy(() => new io.async.Context<SessionHandle<any>>());

export default <Data>() =>
  storage() as Context<SessionHandle<Data>>;
