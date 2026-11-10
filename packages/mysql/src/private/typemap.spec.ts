import typemap from "#typemap";
import test from "@rcompat/test";

test.case(
  "UUID conversion round-trips with native typed-array hex APIs",
  assert => {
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
  },
);
