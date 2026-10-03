import navigation_end, { onNavigation } from "#client/navigation-event";
import test from "@rcompat/test";
import is from "@rcompat/is";

test.case("onNavigation subscribes and unsubscribes", assert => {
  const target = new EventTarget();
  const properties = [
    "addEventListener",
    "dispatchEvent",
    "location",
    "removeEventListener",
  ] as const;
  const originals = properties.map(name => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ] as const);

  Object.defineProperties(globalThis, {
    addEventListener: {
      configurable: true,
      value: target.addEventListener.bind(target),
    },
    dispatchEvent: {
      configurable: true,
      value: target.dispatchEvent.bind(target),
    },
    location: {
      configurable: true,
      value: new URL("https://primate.run/first"),
    },
    removeEventListener: {
      configurable: true,
      value: target.removeEventListener.bind(target),
    },
  });

  try {
    const received: unknown[] = [];
    const unsubscribe = onNavigation(detail => received.push(detail));

    navigation_end("navigate");
    unsubscribe();
    navigation_end("refresh");

    assert(received).equals([{
      source: "navigate",
      url: "https://primate.run/first",
    }]);
  } finally {
    for (const [name, descriptor] of originals) {
      if (is.undefined(descriptor)) {
        Reflect.deleteProperty(globalThis, name);
      } else {
        Object.defineProperty(globalThis, name, descriptor);
      }
    }
  }
});
