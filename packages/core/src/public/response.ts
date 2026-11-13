import abort from "#response/abort";
import binary from "#response/binary";
import defer from "#response/defer";
import error from "#response/error";
import json from "#response/json";
import page from "#response/page";
import redirect from "#response/redirect";
import sse from "#response/sse";
import text from "#response/text";
import view from "#response/view";
import ws from "#response/ws";
import $null from "#response/null";

export type { ResponseDeferred } from "#response/defer";

const response = {
  abort,
  binary,
  defer,
  error,
  json,
  page,
  redirect,
  sse,
  text,
  view,
  ws,
  null: $null,
};

export default response;
