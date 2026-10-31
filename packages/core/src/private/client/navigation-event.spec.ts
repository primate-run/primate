import navigation_event from "#client/navigation-event";
import test from "@rcompat/test";
import is from "@rcompat/is";

test.case("after subscribes and unsubscribes", assert => {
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
    const unsubscribe = navigation_event.after(detail => received.push(detail));

    navigation_event.end("navigate");
    unsubscribe();
    navigation_event.end("refresh");

    assert(received).equals([{
      source: "navigate",
      state: undefined,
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
