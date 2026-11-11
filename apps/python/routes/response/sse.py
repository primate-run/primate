from primate import Response, Route

cleanups: dict[str, int] = {}
sources: dict[str, object] = {}


@Route.get
def get(request):
  scope = request.query.try_get("scope") or ""
  if request.query.has("emit"):
    source = sources.get(scope)
    if source is not None:
      source.send("late", scope)
    return {"sent": source is not None}
  if request.query.has("probe"):
    return {"cleanups": cleanups.get(scope, 0)}
  hold = request.query.has("hold")

  def stream(source):
    source.send("scope", scope)
    if hold:
      sources[scope] = source
    if not hold:
      source.close()

    def cleanup():
      sources.pop(scope, None)
      cleanups[scope] = cleanups.get(scope, 0) + 1

    return cleanup

  return Response.sse(stream)
