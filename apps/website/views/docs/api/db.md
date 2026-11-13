---
title: Database API
---

# Database API

`primate/db` exports the type shared by Primate database adapters. Use `DB` to
type code that accepts a database regardless of its driver:

```ts api-imports=/api/db
import type { DB } from "primate/db";

function close(db: DB) {
  return db.close();
}
```

See the [Stores guide](/docs/stores#configure-a-database) for creating a database
instance and the [Store API](/api/store) for working with records.

## `DB`

`DB<Client = unknown>` is the common interface implemented by database
adapters. `Client` is the driver's underlying client type; leaving it unspecified
allows any driver. Stores and the application migration ledger accept database
instances through this interface.

| Member | Purpose |
|-|-|
| `client` | Underlying driver client, typed as `Client` |
| `schema` | Create, delete, inspect, and alter store schemas |
| `capabilities` | Identifies unsupported migration or transaction operations when present |
| `close()` | Close the database and release its resources |
| `create()`, `createMany()` | Insert one or multiple records |
| `read()` | Count or select records |
| `update()`, `delete()` | Change or remove matching records |

These methods accept store metadata, field values, and query options supplied
by Primate's [Store API](/api/store). They may return synchronously or through a
promise, depending on the adapter. For application queries, use a Store rather
than calling these adapter methods directly.
