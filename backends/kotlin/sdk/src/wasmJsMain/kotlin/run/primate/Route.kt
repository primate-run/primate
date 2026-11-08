package run.primate

typealias Handler = suspend (Request) -> Any?

data class Binding(
  val handler: Handler,
  val contentType: String?,
)

data class RouteMetadata(
  val method: String,
  val contentType: String?,
)

object Route {
  private val handlers = mutableMapOf<String, Binding>()
  private var path: String? = null

  fun scope(path: String) {
    this.path = path
  }

  fun get(handler: Handler) {
    register("GET", null, handler)
  }

  fun get(
    contentType: String,
    handler: Handler,
  ) {
    register("GET", contentType, handler)
  }

  fun post(
    contentType: String,
    handler: Handler,
  ) {
    register("POST", contentType, handler)
  }

  fun post(handler: Handler) {
    register("POST", null, handler)
  }

  fun put(handler: Handler) {
    register("PUT", null, handler)
  }

  fun put(
    contentType: String,
    handler: Handler,
  ) {
    register("PUT", contentType, handler)
  }

  fun delete(handler: Handler) {
    register("DELETE", null, handler)
  }

  fun delete(
    contentType: String,
    handler: Handler,
  ) {
    register("DELETE", contentType, handler)
  }

  fun head(handler: Handler) {
    register("HEAD", null, handler)
  }

  fun head(
    contentType: String,
    handler: Handler,
  ) {
    register("HEAD", contentType, handler)
  }

  fun connect(handler: Handler) {
    register("CONNECT", null, handler)
  }

  fun connect(
    contentType: String,
    handler: Handler,
  ) {
    register("CONNECT", contentType, handler)
  }

  fun options(handler: Handler) {
    register("OPTIONS", null, handler)
  }

  fun options(
    contentType: String,
    handler: Handler,
  ) {
    register("OPTIONS", contentType, handler)
  }

  fun trace(handler: Handler) {
    register("TRACE", null, handler)
  }

  fun trace(
    contentType: String,
    handler: Handler,
  ) {
    register("TRACE", contentType, handler)
  }

  fun patch(handler: Handler) {
    register("PATCH", null, handler)
  }

  fun patch(
    contentType: String,
    handler: Handler,
  ) {
    register("PATCH", contentType, handler)
  }

  fun binding(
    method: String,
    path: String,
  ): Binding = handlers["$method $path"] ?: error("route not registered: $method $path")

  fun registry(path: String): List<RouteMetadata> =
    handlers.mapNotNull { (key, binding) ->
      val suffix = " $path"
      if (!key.endsWith(suffix)) return@mapNotNull null
      RouteMetadata(key.removeSuffix(suffix), binding.contentType)
    }

  fun clear() {
    handlers.clear()
    path = null
  }

  private fun register(
    method: String,
    contentType: String?,
    handler: Handler,
  ) {
    val path = path ?: return
    val key = "$method $path"
    check(handlers.put(key, Binding(handler, contentType)) == null) {
      "duplicate route: $key"
    }
  }
}
