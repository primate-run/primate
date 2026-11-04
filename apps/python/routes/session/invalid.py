from primate import Route, Session


@Route.get
async def get(request):
    await Session.create({"foo": 42})
    return "unexpected session"
