from primate import Response, Route


@Route.get
def get(request):
    def on_open(socket):
        socket.send("hello")

    def on_message(socket, message):
        socket.send(message)

    return Response.ws({"open": on_open, "message": on_message})
