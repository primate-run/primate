package routes.response.sse

import run.primate.Response
import run.primate.Route

private val cleanups = mutableMapOf<String, Int>()
private val sources = mutableMapOf<String, Response.SSE.Source>()

fun main() {
  Route.get { request ->
    val scope = request.query["scope"] ?: ""
    if (request.query["emit"] != null) {
      val source = sources[scope]
      source?.send("late", scope)
      return@get mapOf("sent" to (source != null))
    }
    if (request.query["probe"] != null) {
      return@get mapOf("cleanups" to (cleanups[scope] ?: 0))
    }
    val hold = request.query["hold"] != null
    Response.SSE({ source ->
      source.send("scope", scope)
      if (hold) sources[scope] = source
      if (!hold) source.close()
      val cleanup = {
        sources.remove(scope)
        cleanups[scope] = (cleanups[scope] ?: 0) + 1
        if (scope == "throwing") error("SSE cleanup failed")
      }
      cleanup
    })
  }
}
