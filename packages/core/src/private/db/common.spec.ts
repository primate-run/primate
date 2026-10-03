import common from "#db/common";
import test from "@rcompat/test";
import is from "@rcompat/is";

const uuid_v7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

test.case("generates UUIDv7 without Uint8Array toHex", assert => {
  const prototype = Uint8Array.prototype as unknown as {
    toHex?: () => string;
  };
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "toHex");
  Object.defineProperty(prototype, "toHex", {
    configurable: true,
    value: undefined,
  });

  try {
    assert(uuid_v7.test(common.generate_uuid("uuid"))).true();
    assert(uuid_v7.test(common.generate_uuid("uuid_v7"))).true();
  } finally {
    if (is.undefined(descriptor)) {
      delete prototype.toHex;
    } else {
      Object.defineProperty(prototype, "toHex", descriptor);
    }
  }
});
