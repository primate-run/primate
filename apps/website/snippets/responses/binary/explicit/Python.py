from primate import Response, Route


@Route.get
def get(request):
    return Response.binary(bytes([0, 127, 128, 255]))
