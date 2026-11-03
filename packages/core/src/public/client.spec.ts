import client, * as public_client from "@primate/core/client";
import is from "@rcompat/is";
import test from "@rcompat/test";

test.case("public client keeps module state on default", assert => {
  assert(public_client.default === client).true();
  assert(is.function(client.getModules)).true();
  assert(is.function(client.subscribeModules)).true();
  assert("getModules" in public_client).false();
  assert("subscribeModules" in public_client).false();
});
