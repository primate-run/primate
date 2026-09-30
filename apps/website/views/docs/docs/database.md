---
title: Using databases
---
# Databases

Databases back stores. Define one in your project, map it to a path alias in
`tsconfig.json`, and import it wherever you need it.

## Available databases

| Database                                | Storage        | Type        |
| --------------------------------------- | -------------- | ----------- |
| [MemoryDB](#memorydb)                   | in-memory      | relational  |
| [SQLite](/docs/database/sqlite)         | in-memory/file | relational  |
| [MySQL](/docs/database/mysql)           | DBMS           | relational  |
| [PostgreSQL](/docs/database/postgresql) | DBMS           | relational  |
| [OracleDB](/docs/database/oracle)       | DBMS           | relational  |
| [JSONDB](/docs/database/jsondb)         | JSON files     | document    |
| [MongoDB](/docs/database/mongodb)       | DBMS           | document    |

## MemoryDB

For development, tests, or ephemeral use, Primate ships a built-in in-memory
database:

```ts
import memorydb from "primate/memorydb";

const db = memorydb();
```

MemoryDB requires no configuration and holds no state between instances. It is
particularly useful in test suites where you want a clean database per test.

## Setting up a database

Create a file for your database configuration and map it to a path alias in
`tsconfig.json`:

```ts
// config/db.ts
import postgresql from "@primate/postgresql";

export default postgresql({
  host: "localhost",
  port: 5432,
  database: "myapp",
  username: "myapp",
  password: "myapp",
});
```

```json
// tsconfig.json
{
  "compilerOptions": {
    "paths": {
      "@/config/db": ["config/db"]
    }
  }
}
```

The `@/config/db` alias is conventional but not required — `@db`, `@/db`, or any other
alias you prefer works equally well.

If you plan to use your database or stores outside of Primate, make sure to add
a `package.json` import as well.
```json
// package.json
{
  "imports": {
    "@/config/db": "./config/db.ts"
  }
}
```

## Using a database in a store

Import your database and pass it explicitly to the store:

```ts
import db from "@/config/db";
import store from "primate/store";
import p from "pema";

export default store({
  table: "post",
  db,
  schema: {
    id: store.key.primary(p.u32),
    title: p.string,
  },
});
```

See the [stores](/docs/stores) page for the full store API.

## Connection pools

PostgreSQL, MySQL, and MongoDB accept the same optional pool controls:

```ts
const db = postgresql({
  database: "myapp",
  pool: {
    max: 10,
    connectTimeout: 5_000,
    idleTimeout: 60_000,
  },
});
```

Timeouts are in milliseconds. `connectTimeout` limits establishing a new
network connection; it does not limit how long a query can wait for pool
capacity. Omitted values preserve each driver's defaults. See the driver page
for exact defaults and `idleTimeout: 0` behavior.

Use `fork()` when work needs capacity and lifecycle independent from the Store
pool, such as a long transaction:

```ts
const dedicated = db.fork({ pool: { max: 2 } });

try {
  // dedicated.client, dedicated.sql(), and Store operations use another pool
} finally {
  await dedicated.close();
}
```

The fork privately inherits the endpoint, credentials, and omitted pool
controls. Closing it does not close the parent, and closing the parent does not
close the fork. Call `close()` on every fork you create.

## Typed bespoke SQL

For queries that don't fit the store API — complex joins, aggregates,
database-specific functions, or raw DDL — all four SQL drivers (SQLite, MySQL,
PostgreSQL, and OracleDB) expose `db.sql`:

```ts
import db from "@/config/db";
import p from "pema";

const findByAge = db.sql({
  input: p({ age: p.u8 }),
  query: "SELECT name FROM users WHERE age > :age",
  output: p.array(p({ name: p.string })),
});

const results = await findByAge({ age: 18 });
```

`db.sql` returns a function. Named placeholders (`:age`) map to input schema
keys. TypeScript enforces at compile time that every placeholder has a matching
input key and vice versa. Input is validated against the input schema before
the query runs. Output is validated against the output schema after.

Both `input` and `output` are optional. A write-only query needs no output:

```ts
const insert = db.sql({
  input: p({ name: p.string, age: p.u8 }),
  query: "INSERT INTO users (name, age) VALUES (:name, :age)",
});

await insert({ name: "John", age: 30 });
```

A query with no parameters needs no input:

```ts
const findAll = db.sql({
  query: "SELECT name FROM users",
  output: p.array(p({ name: p.string })),
});

const results = await findAll();
```

DDL statements work too:

```ts
const createIndex = db.sql({
  query: "CREATE INDEX idx_users_name ON users (name)",
});

await createIndex();
```

### Store schema interoperability

`db.sql` accepts a store's schema directly as input, letting you reuse your
existing type definitions without duplication:

```ts
import db from "@/config/db";
import User from "@/stores/User";

const findByAge = db.sql({
  input: User.schema,
  query: "SELECT name FROM users WHERE age > :age",
  output: p.array(p({ name: p.string })),
});
```

TypeScript enforces that every required field in the store schema has a
matching placeholder in the query. Optional fields are exempt. If a required
field is missing from the query, the error tells you exactly which placeholders
are missing.

Placeholder translation is handled automatically per driver — SQLite uses
`$name`, MySQL uses `:name` natively, PostgreSQL and OracleDB translate to
positional parameters. You always write `:name` and the driver does the rest.

## Typical project layout

```
config/
  db.ts               # database configuration
stores/
  Post.ts             # store using @/config/db
```
