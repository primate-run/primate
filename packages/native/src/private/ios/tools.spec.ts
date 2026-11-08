import tools from "#ios/tools";
import test from "@rcompat/test";

test.case("returns tool output without its trailing newline", async assert => {
  const stdout = await tools.run("echo", ["native"]);

  assert(stdout).equals("native");
});

test.case("keeps interior newlines", async assert => {
  const stdout = await tools.run("printf", ["a\\nb\\n"]);

  assert(stdout).equals("a\nb");
});

test.case("throws a coded error for a failing tool", async assert => {
  const failure = async () => tools.run("false", []);

  await assert(failure).throws("failed");
});
