import apply from "#db/migration/apply";
import create from "#db/migration/create";
import status from "#db/migration/status";
import upgrade from "#db/migration/upgrade";

const migration = { apply, create, status, upgrade };

export default migration;
