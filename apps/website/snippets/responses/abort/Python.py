from primate import Response, Route


@Route.get
def get(request):
    return Response.abort({"body": "Not Found", "status": 404})
