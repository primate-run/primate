import navigation from "#client/navigate";
import navigation_event from "#client/navigation-event";
import type { NavigateOptions } from "#client/navigate";
import type {
  NavigationEventDetail,
  NavigationListener,
  NavigationSource,
} from "#client/navigation-event";

function navigate(
  href: string,
  options_or_event?: NavigateOptions | Event,
  event?: Event,
) {
  return navigation.go(href, options_or_event, event);
}

navigate.refresh = navigation.refresh;
navigate.after = navigation_event.after;
navigate.state = navigation.state;

export type {
  NavigateOptions,
  NavigationEventDetail,
  NavigationListener,
  NavigationSource,
};

export default navigate;
