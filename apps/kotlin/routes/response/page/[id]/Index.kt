package routes.response.page.dynamic

import run.primate.Response
import run.primate.Route

fun main() {
  Route.get { request ->
    val options =
      if (request.query["created"] != null) mapOf("status" to 201) else emptyMap()
    Response.Page(mapOf("id" to request.path["id"], "variant" to "dynamic"), options)
  }
}
