package routes.session

import run.primate.Route

fun main() {
  Route.get { request ->
    request.session.create(mapOf("userId" to 42))
    request.session.get()
  }
}
