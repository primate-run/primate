package consumer

import run.primate.Request
import run.primate.Response
import run.primate.Route
import run.primate.SessionData

private val data: SessionData = mapOf("ready" to true)

fun register() {
  Route.get { request: Request ->
    request.session.set(data)
    Response.Redirect(request.query["next"] ?: "/ready")
  }
}
