import type JSONValue from "@rcompat/type/JSONValue";

interface RequestBody {
  text(): Promise<string>;

  json(): Promise<JSONValue>;

  form(): Promise<Record<string, string>>;
  formEntries(): Promise<[string, string][]>;

  multipart(): Promise<{
    form: Record<string, string>;
    files: Record<string, File>;
  }>;

  blob(): Promise<Blob>;
}
