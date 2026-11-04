from primate import Route


@Route.get
def get(request):
    with open("/tmp/primate-run-source") as source:
        return source.read()
