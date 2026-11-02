import is from "@rcompat/is";

const database_writes = new Set<PropertyKey>([
  "create",
  "createMany",
  "delete",
  "sequence",
  "update",
]);
const schema_writes = new Set<PropertyKey>(["alter", "create", "delete"]);

function denied(): never {
  throw new Error("read-only migration database");
}

function bind(target: object, property: PropertyKey, receiver: unknown) {
  const value = Reflect.get(target, property, receiver);
  return is.function(value) ? value.bind(target) : value;
}

export default function readonly<D extends object>(db: D): D {
  return new Proxy(db, {
    get(target, property, receiver) {
      if (database_writes.has(property)) return denied;
      if (property !== "schema") return bind(target, property, receiver);
      const schema = Reflect.get(target, property, receiver) as object;
      return new Proxy(schema, {
        get(schema_target, schema_property, schema_receiver) {
          if (schema_writes.has(schema_property)) return denied;
          return bind(schema_target, schema_property, schema_receiver);
        },
      });
    },
  });
}
