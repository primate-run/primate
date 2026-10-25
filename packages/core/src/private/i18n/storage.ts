import lazy from "#lazy";
import io from "@rcompat/io";

export default lazy(() => new io.async.Context<any>());
