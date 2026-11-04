from primate import Route, Session

@Route.get
async def get(request):
    data = await Session.try_get()
    return data if data else None
