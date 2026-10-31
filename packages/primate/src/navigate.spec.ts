import navigate from "primate/navigate";
import is from "@rcompat/is";
import test from "@rcompat/test";

test.case("navigate public entrypoint exposes the callable API", assert => {
  assert(is.function(navigate)).true();
  assert(is.function(navigate.refresh)).true();
  assert(is.function(navigate.after)).true();
  assert(is.function(navigate.state)).true();
});
