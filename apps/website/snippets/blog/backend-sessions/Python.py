from primate import Route, Session


@Route.get
async def get(request):
    await Session.create({"user_id": 42})
    return await Session.get()
