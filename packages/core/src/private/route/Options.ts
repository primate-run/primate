import type http from "@rcompat/http";
import type { AsyncType, ObjectType } from "pema";
import type { Parsed } from "pema";

type MIME = Omit<typeof http.MIME, "resolve" | "extension">;
type MIMEValue = MIME[keyof MIME];
type BodySchema = Parsed<unknown> | AsyncType;

type RouteOptions = {
  limit?: number;
  contentType?: MIMEValue;
  body?: BodySchema;
  path?: ObjectType | AsyncType;
  query?: ObjectType | AsyncType;
};

export type { RouteOptions as default };
