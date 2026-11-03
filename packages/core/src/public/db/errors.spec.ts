import errors, * as public_errors from "@primate/core/db/errors";
import is from "@rcompat/is";
import test from "@rcompat/test";

test.case("public database error codes live on default", assert => {
  assert(public_errors.default === errors).true();
  assert(is.string(errors.Code.sql_input_missing)).true();
  assert("Code" in public_errors).false();
});
