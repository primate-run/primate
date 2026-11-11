from primate import Response, Route


@Route.get
def get(request):
  options = {"status": 201} if request.query.has("created") else {}
  return Response.page(
    {"id": request.path["id"], "variant": "dynamic"}, options
  )
