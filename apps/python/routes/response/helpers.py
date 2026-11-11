from primate import Response, Route


@Route.get
def get(request):
  kind = request.query.get("type")
  if kind == "abort":
    return Response.abort({"body": "teapot", "status": 418})
  if kind == "binary":
    return Response.binary(bytes([0, 127, 128, 255]))
  if kind == "json":
    return Response.json({"ok": True}, {"status": 201})
  if kind == "null":
    return Response.null()
  return Response.text("created", {"status": 202})
