import sha256 from "#sha256";
import test from "@rcompat/test";

for (const [input, expected] of [
  ["", "e3b0c44298fc1c149afbf4c8996fb924"
    + "27ae41e4649b934ca495991b7852b855"],
  ["abc", "ba7816bf8f01cfea414140de5dae2223"
    + "b00361a396177a9cb410ff61f20015ad"],
  ["Primate 🐒", "aa9c3b8e3b43c5d9358e9454b2b0e25b"
    + "5a5ca7ab3d27c5289b1d6a88dd4f97ae"],
] as const) {
  test.case(`SHA-256 hashes ${JSON.stringify(input)}`, async assert => {
    assert(await sha256(input)).equals(expected);
  });
}
