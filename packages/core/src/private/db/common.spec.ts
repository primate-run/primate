import common from "#db/common";
import test from "@rcompat/test";

const uuid_v7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

test.case("generates UUIDv7 with native typed-array hex conversion", assert => {
  assert(uuid_v7.test(common.generate_uuid("uuid"))).true();
  assert(uuid_v7.test(common.generate_uuid("uuid_v7"))).true();
});
