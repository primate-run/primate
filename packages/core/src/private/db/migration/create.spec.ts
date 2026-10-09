import { generate_migration } from "#db/migration/create";
import test from "@rcompat/test";

test.case("generates an app.migrate declaration", assert => {
  const source = generate_migration("23f24df1", ["a81f3c20"], []);

  assert(source).includes('import app from "@/app";');
  assert(source).includes('id: "23f24df1"');
  assert(source).includes('parents: ["a81f3c20"]');
  assert(source.includes("run(")).false();
});
