package routes.reject

import kotlinx.coroutines.delay
import run.primate.Route

fun main() {
  Route.get { request ->
    delay(10)
    request.session.get()
  }
}
