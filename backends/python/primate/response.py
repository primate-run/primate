from collections.abc import Callable
from typing import Any


class Response:
  @staticmethod
  def page(
    props: dict[str, Any] | None = None,
    options: dict[str, Any] | None = None,
  ) -> dict[str, Any]:
    return {"__PRMT__": "page", "props": props or {}, "options": options or {}}

  @staticmethod
  def abort(options: dict[str, Any]) -> dict[str, Any]:
    return {"__PRMT__": "abort", "options": options}

  @staticmethod
  def binary(
    body: bytes | bytearray,
    options: dict[str, Any] | None = None,
  ) -> dict[str, Any]:
    return {"__PRMT__": "binary", "body": body, "options": options or {}}

  @staticmethod
  def json(
    body: Any,
    options: dict[str, Any] | None = None,
  ) -> dict[str, Any]:
    return {"__PRMT__": "json", "body": body, "options": options or {}}

  @staticmethod
  def null() -> dict[str, Any]:
    return {"__PRMT__": "null"}

  @staticmethod
  def text(
    body: str,
    options: dict[str, Any] | None = None,
  ) -> dict[str, Any]:
    return {"__PRMT__": "text", "body": body, "options": options or {}}

  @staticmethod
  def sse(
    body: Callable[[Any], Callable[[], None] | None],
    options: dict[str, Any] | None = None,
  ) -> dict[str, Any]:
    return {"__PRMT__": "sse", "body": body, "options": options or {}}

  @staticmethod
  def ws(actions: dict[str, Callable[..., Any]]) -> dict[str, Any]:
    return {"__PRMT__": "ws", "actions": actions}

  @staticmethod
  def view(
    name: str,
    props: dict[str, Any] | None = None,
    options: dict[str, Any] | None = None,
  ) -> dict[str, Any]:
    """
    Create a view response.

    Args:
        name: The view template name
        props: Props to pass to the view
        options: Additional view options

    Returns:
        Response object for the Primate framework
    """
    return {
      "__PRMT__": "view",
      "name": name,
      "props": props or {},
      "options": options or {},
    }

  @staticmethod
  def redirect(location: str, status: int | None = None) -> dict[str, Any]:
    """
    Create a redirect response.

    Args:
        location: URL to redirect to
        status: HTTP status code (optional)

    Returns:
        Response object for the Primate framework
    """
    result: dict[str, Any] = {"__PRMT__": "redirect", "location": location}
    if status is not None:
      result["status"] = status
    return result

  @staticmethod
  def error(options: dict[str, Any] | None = None) -> dict[str, Any]:
    """Create an error response

    Args:
        options: dict with body, status, page keys (optional)
    """
    return {"__PRMT__": "error", "options": options or {}}
