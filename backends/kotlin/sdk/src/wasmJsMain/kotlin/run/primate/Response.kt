package run.primate

sealed interface Response {
  data class Error(
    val body: String = "Internal Server Error",
    val status: Int = 500,
  ) : Response

  data class Redirect(
    val location: String,
    val status: Int = 302,
  ) : Response

  data class View(
    val name: String,
    val props: Map<String, Any?> = emptyMap(),
  ) : Response
}
