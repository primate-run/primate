from primate import Response, Route

closures: dict[str, int] = {}


@Route.get
def get(request):
  scope = request.query.try_get("scope") or ""
  if request.query.has("probe"):
    return {"closures": closures.get(scope, 0)}

  def on_open(socket):
    socket.send(f"open-{scope}")

  def on_message(socket, message):
    if isinstance(message, str):
      if message == "close":
        socket.close(1000, "done")
        return
      socket.send(f"{scope}:{message}")
    else:
      socket.send(message)

  def on_close(socket, code, reason):
    closures[scope] = closures.get(scope, 0) + 1

  return Response.ws(
    {"open": on_open, "message": on_message, "close": on_close}
  )
