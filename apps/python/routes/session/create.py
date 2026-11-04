from primate import Route, Session


@Route.get
async def get(request):
    await Session.create({"foo": request.query.try_get("foo") or "bar"})

    return await Session.get()
