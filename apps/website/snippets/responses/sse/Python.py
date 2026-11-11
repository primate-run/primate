from primate import Response, Route


@Route.get
def get(request):
    def start(source):
        source.send("open", "hi!")

    return Response.sse(start)
