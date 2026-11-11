from primate import Response, Route


@Route.get
def get(request):
    return Response.json({"ok": True}, {"status": 201})
