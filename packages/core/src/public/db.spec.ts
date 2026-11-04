import db, * as public_db from "@primate/core/db";
import is from "@rcompat/is";
import test from "@rcompat/test";

test.case("public database helpers live on the default aggregate", assert => {
  assert(public_db.default === db).true();
  assert(is.function(db.replace_sql_parameters)).true();
  assert(is.function(db.sql_placeholders)).true();
  assert(is.function(db.transaction.start)).true();
  assert(is.function(db.transaction.unsupported)).true();
  assert("replace_sql_parameters" in public_db).false();
  assert("sql_placeholders" in public_db).false();
  assert("transaction" in public_db).false();
});
