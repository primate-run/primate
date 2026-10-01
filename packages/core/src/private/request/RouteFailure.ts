/** Preserves a known route template when matching or validation fails. */
export default class RouteFailure {
  readonly cause: unknown;
  readonly route: string;

  constructor(cause: unknown, route: string) {
    this.cause = cause;
    this.route = route;
  }
}
