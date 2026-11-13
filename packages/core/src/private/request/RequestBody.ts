import E from "#errors";
import body_patch from "#request/body-patch";
import body_limits from "#request/body-limits";
import type { BodyLimits } from "#request/body-limits";
import assert from "@rcompat/assert";
import http from "@rcompat/http";
import is from "@rcompat/is";
import type { Dict, JSONValue } from "@rcompat/type";
import type { AsyncType, Parsed } from "pema";

type Form = Dict<string>;
type FormEntries = [string, string][];
type Files = Dict<File>;
type MIMES = typeof http.MIME;
type MIME = MIMES[keyof MIMES];
const form_mime = http.MIME.APPLICATION_X_WWW_FORM_URLENCODED;

type BodyOptions = {
  contentType?: MIME;
  schema?: Parsed<unknown> | AsyncType;
  limit?: number;
};

export default class RequestBody {
  #request: Request;
  #parsed: boolean = false;
  #options: BodyOptions | undefined;
  #limits: BodyLimits;

  constructor(request: Request, options?: BodyOptions,
    limits: BodyLimits = body_limits.defaults) {
    this.#request = request;
    this.#options = options;
    this.#limits = limits;
  }

  #parse(mime: MIME) {
    if (this.#parsed) throw E.request_body_already_parsed();
    const raw = this.#request.headers.get("content-type") ?? "none";
    const content_type = raw.split(";")[0].trim().toLowerCase();
    assert.true(mime === content_type);
    this.#parsed = true;
  }

  [body_patch](options: BodyOptions): RequestBody {
    return new RequestBody(this.#request, options, this.#limits);
  }

  async #receive(upload = false) {
    const limit = this.#options?.limit
      ?? (upload ? this.#limits.uploadLimit : this.#limits.limit);
    const stream = this.#request.body;
    const declared = this.#request.headers.get("content-length");
    if (!is.null(declared) && /^\d+$/.test(declared)
      && Number(declared) > limit) {
      // Do not wait on transport teardown before returning the 413.
      if (!is.null(stream)) void stream.cancel().catch(() => {});
      throw E.request_body_too_large(limit);
    }
    let bytes = new Uint8Array(0);
    let size = 0;
    if (!is.null(stream)) {
      const reader = stream.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value.byteLength > limit - size) {
            void reader.cancel().catch(() => {});
            throw E.request_body_too_large(limit);
          }
          const needed = size + value.byteLength;
          if (needed > bytes.byteLength) {
            // Bound storage independently of the number of tiny chunks.
            const capacity = Math.min(limit,
              Math.max(needed, bytes.byteLength * 2, 1024));
            const grown = new Uint8Array(capacity);
            grown.set(bytes.subarray(0, size));
            bytes = grown;
          }
          bytes.set(value, size);
          size = needed;
        }
      } finally {
        reader.releaseLock();
      }
    }
    return new Response(bytes.subarray(0, size), {
      headers: { "Content-Type": this.#request.headers.get("content-type")! },
    });
  }

  async json(): Promise<JSONValue> {
    this.#parse(http.MIME.APPLICATION_JSON);
    const raw = await (await this.#receive()).json();
    return this.#options?.contentType === http.MIME.APPLICATION_JSON
      && is.defined(this.#options.schema)
      ? await this.#options.schema.parse(raw) as JSONValue
      : raw;
  }

  async form(): Promise<Form> {
    this.#parse(form_mime);
    const form: Form = Object.create(null);
    for (const [key, value] of (await (await this.#receive()).formData())
      .entries()) {
      form[key] = assert.string(value);
    }
    const raw = form;
    return this.#options?.contentType === form_mime
      && is.defined(this.#options.schema)
      ? await this.#options.schema.parse(raw) as Form
      : raw;
  }

  async formEntries(): Promise<FormEntries> {
    this.#parse(form_mime);
    const entries: FormEntries = [];
    for (const [key, value] of (await (await this.#receive()).formData())
      .entries()) {
      entries.push([key, assert.string(value)]);
    }
    return entries;
  }

  async multipart(): Promise<{ form: Form; files: Files }> {
    this.#parse(http.MIME.MULTIPART_FORM_DATA);
    const form: Form = Object.create(null);
    const files: Files = Object.create(null);
    for (const [key, value] of (await (await this.#receive(true)).formData())
      .entries()) {
      if (is.string(value)) {
        form[key] = value;
      } else {
        files[key] = value;
      }
    }
    const raw = { form, files };
    return this.#options?.contentType === http.MIME.MULTIPART_FORM_DATA
      && is.defined(this.#options.schema)
      ? await this.#options.schema.parse(raw) as { form: Form; files: Files }
      : raw;
  }

  async text(): Promise<string> {
    this.#parse(http.MIME.TEXT_PLAIN);
    const raw = await (await this.#receive()).text();
    return this.#options?.contentType === http.MIME.TEXT_PLAIN
      && is.defined(this.#options.schema)
      ? await this.#options.schema.parse(raw) as string
      : raw;
  }

  async blob(): Promise<Blob> {
    this.#parse(http.MIME.APPLICATION_OCTET_STREAM);
    const raw = await (await this.#receive(true)).blob();
    return this.#options?.contentType === http.MIME.APPLICATION_OCTET_STREAM
      && is.defined(this.#options.schema)
      ? await this.#options.schema.parse(raw) as Blob
      : raw;
  }
}
