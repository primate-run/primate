package routes.sse

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get {
    Response.SSE({ source ->
      source.send("open", "hi!")
      null // Return a cleanup callback when subscribing to external events.
    })
  }
}
