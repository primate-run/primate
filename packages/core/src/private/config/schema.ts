import type DB from "#db/DB";
import type I18NConfig from "#i18n/Config";
import type Module from "#Module";
import body_limits from "#request/body-limits";
import env from "@rcompat/env";
import type { Dict } from "@rcompat/type";
import type { ObjectType, Parsed } from "pema";
import p from "pema";

export default p({
  build: {
    external: p.array(p.string).unique().default([]),
  },
  conditions: p.array(p.string).unique().default([]),
  client: p.object({
    partitions: p.dict(p.string),
    routes: p.dict(p.string),
  }).optional(),
  http: {
    body: {
      limit: p.uint.min(1).max(Number.MAX_SAFE_INTEGER)
        .default(body_limits.defaults.limit),
      uploadLimit: p.uint.min(1).max(Number.MAX_SAFE_INTEGER)
        .default(body_limits.defaults.uploadLimit),
    },
    csp: p.dict(p.array(p.string)).optional(),
    headers: p.dict().optional(),
    host: p.string.default(() => env.try("HOST") ?? "localhost"),
    port: p.uint.port().default(() => +(env.try("PORT") ?? 6161)),
    timeout: p.object({
      /** Consecutive in-flight network inactivity in milliseconds. */
      inactivity: p.uint.max(255_000).optional(),
      /** Total request receipt time in milliseconds. */
      request: p.uint.max(2_147_483_647).optional(),
      /** Total request-header receipt time in milliseconds. */
      headers: p.uint.max(2_147_483_647).optional(),
    }).closed().optional(),
    ssl: {
      cert: p.string.optional(),
      key: p.string.optional(),
    },
    static: {
      root: p.string.default("/"),
    },
  },
  livereload: {
    exclude: p.array(p.string).optional(),
    host: p.string.optional(),
    port: p.uint.port().optional(),
  },
  migrations: p.object({
    table: p.string,
    db: p.pure<DB>(),
  }).optional(),
  env: {
    schema: p.pure<ObjectType<Dict<Parsed<unknown>>>>().optional(),
  },
  i18n: p.pure<I18NConfig>().optional(),
  loaders: p.dict(p.literal("file")).optional(),
  entrypoints: p.dict(p.string).optional(),
  modules: p.array(p.object({
    name: p.string,
    setup: p.function,
  }).shape<Module>())
    .uniqueBy(member => member.name)
    .default([]),
});
