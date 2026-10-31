import navigation from "#client/navigate";
import navigation_event from "#client/navigation-event";
import navigate from "@primate/core/navigate";
import test from "@rcompat/test";

test.case("public navigate exposes callable API", async assert => {
  const original = navigation.go;
  let args: Parameters<typeof navigation.go> | undefined;
  navigation.go = ((...received: Parameters<typeof navigation.go>) => {
    args = received;
    return Promise.resolve();
  }) as typeof navigation.go;

  try {
    const options = { replace: true };
    await navigate("/next", options);

    assert(args).equals(["/next", options, undefined]);
    assert(navigate.refresh === navigation.refresh).true();
    assert(navigate.after === navigation_event.after).true();
    assert(navigate.state === navigation.state).true();
  } finally {
    navigation.go = original;
  }
});
