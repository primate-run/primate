import is from "@rcompat/is";

const buttonId = "docs-menu-button";
const navigationId = "docs-navigation";
const backdropId = "docs-menu-backdrop";
const mobileQuery = "(max-width: 1200px)";
const scroll_positions = new Map<string, number>();

function remember_scroll(sidebar: HTMLElement) {
  scroll_positions.set(sidebar.dataset.base!, sidebar.scrollTop);
}

function restore_scroll(sidebar: HTMLElement) {
  const position = scroll_positions.get(sidebar.dataset.base!);
  if (!is.undefined(position)) sidebar.scrollTop = position;
}

function button() {
  return document.getElementById(buttonId) as HTMLButtonElement | null;
}

function navigation() {
  return document.getElementById(navigationId) as HTMLElement | null;
}

function backdrop() {
  return document.getElementById(backdropId) as HTMLButtonElement | null;
}

function set(expanded: boolean, restoreFocus = true) {
  const trigger = button();
  const sidebar = navigation();
  const shade = backdrop();

  if (is.null(trigger) || is.null(sidebar) || is.null(shade)) return;

  const wasOpen = sidebar.dataset.open === "true";
  sidebar.dataset.open = String(expanded);
  sidebar.inert = !expanded && window.matchMedia(mobileQuery).matches;
  trigger.setAttribute("aria-expanded", String(expanded));
  trigger.setAttribute(
    "aria-label",
    `${expanded ? "Close" : "Open"} documentation navigation`,
  );
  shade.hidden = !expanded;
  document.body.classList.toggle("docs-menu-open", expanded);

  if (expanded) {
    sidebar.querySelector<HTMLAnchorElement>("a")?.focus();
  } else if (wasOpen && restoreFocus) {
    trigger.focus();
  }
}

function open() {
  set(true);
}

function close(restoreFocus = true) {
  set(false, restoreFocus);
}

function toggle() {
  navigation()?.dataset.open === "true" ? close() : open();
}

function sync() {
  const sidebar = navigation();
  const mobile = window.matchMedia(mobileQuery).matches;

  if (!mobile) close(false);
  if (!is.null(sidebar)) {
    sidebar.inert = mobile && sidebar.dataset.open !== "true";
  }
}

const docs_navigation = {
  close, mobileQuery, open, remember_scroll, restore_scroll, sync, toggle,
};

export default docs_navigation;
