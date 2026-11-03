import boot from "#client/boot";
import test from "@rcompat/test";

const event = (overrides: Partial<MouseEvent> = {}) => ({
  altKey: false,
  button: 0,
  ctrlKey: false,
  defaultPrevented: false,
  metaKey: false,
  shiftKey: false,
  ...overrides,
}) as MouseEvent;

const anchor = ({
  download = false,
  href = "https://primate.run/other",
  target = "",
} = {}) => ({
  hasAttribute: (name: string) => name === "download" && download,
  href,
  target,
}) as HTMLAnchorElement;

test.case("client intercepts ordinary primary-button links", assert => {
  assert(boot.intercept_link(event(), anchor())).true();
  assert(boot.intercept_link(event(), anchor({ target: "_self" }))).true();
  assert(boot.intercept_link(event(), anchor({ target: "_SELF" }))).true();
});

test.case("client leaves cancelled link clicks to the app", assert => {
  assert(boot.intercept_link(event({ defaultPrevented: true }), anchor()))
    .false();
});

test.case("client leaves non-primary link clicks to the browser", assert => {
  assert(boot.intercept_link(event({ button: 1 }), anchor())).false();
  assert(boot.intercept_link(event({ button: 2 }), anchor())).false();
});

test.case("client leaves modified link clicks to the browser", assert => {
  assert(boot.intercept_link(event({ metaKey: true }), anchor())).false();
  assert(boot.intercept_link(event({ ctrlKey: true }), anchor())).false();
  assert(boot.intercept_link(event({ shiftKey: true }), anchor())).false();
  assert(boot.intercept_link(event({ altKey: true }), anchor())).false();
});

test.case("client leaves targeted links to the browser", assert => {
  assert(boot.intercept_link(event(), anchor({ target: "_blank" }))).false();
  assert(boot.intercept_link(event(), anchor({ target: "preview" }))).false();
});

test.case("client leaves downloads and empty links to the browser", assert => {
  assert(boot.intercept_link(event(), anchor({ download: true }))).false();
  assert(boot.intercept_link(event(), anchor({ href: "" }))).false();
});
