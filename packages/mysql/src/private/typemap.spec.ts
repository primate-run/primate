import typemap from "#typemap";
import test from "@rcompat/test";
import is from "@rcompat/is";

test.case("UUID conversion does not require typed-array hex APIs", assert => {
  const constructor = Uint8Array as unknown as {
    fromHex?: (value: string) => Uint8Array;
  };
  const prototype = Uint8Array.prototype as unknown as {
    toHex?: () => string;
  };
  const from_hex = Object.getOwnPropertyDescriptor(constructor, "fromHex");
  const to_hex = Object.getOwnPropertyDescriptor(prototype, "toHex");
  Object.defineProperty(constructor, "fromHex", {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(prototype, "toHex", {
    configurable: true,
    value: undefined,
  });

  try {
    const uuid = "01932b6e-5a2f-7e4f-9a3b-4f6d2c8b1a0e";
    const uuid_type = typemap.uuid as {
      bind(value: string): Uint8Array<ArrayBuffer>;
      unbind(value: Uint8Array<ArrayBuffer>): string;
    };
    const bytes = uuid_type.bind(uuid);

    assert([...bytes]).equals([
      1, 147, 43, 110, 90, 47, 126, 79,
      154, 59, 79, 109, 44, 139, 26, 14,
    ]);
    assert(uuid_type.unbind(bytes)).equals(uuid);
  } finally {
    if (is.undefined(from_hex)) {
      delete constructor.fromHex;
    } else {
      Object.defineProperty(constructor, "fromHex", from_hex);
    }
    if (is.undefined(to_hex)) {
      delete prototype.toHex;
    } else {
      Object.defineProperty(prototype, "toHex", to_hex);
    }
  }
});
