import lazy from "#lazy";
import type RequestFacade from "#request/RequestFacade";
import io from "@rcompat/io";

export default lazy(() => new io.async.Context<RequestFacade>());
