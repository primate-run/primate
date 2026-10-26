import { readFile, writeFile } from "node:fs/promises";
import is from "@rcompat/is";

type Data = Record<string, Record<string, unknown>[]>;

export default class TestDB {
  client = undefined;
  private file: string;
  private keepalive?: ReturnType<typeof setInterval>;

  constructor(file: string) {
    this.file = file;
    if (process.env.PRIMATE_MIGRATION_TEST_KEEPALIVE === "1") {
      this.keepalive = setInterval(() => undefined, 60_000);
    }
  }

  get capabilities() {
    if (process.env.PRIMATE_MIGRATION_TEST_UNSUPPORTED !== "1") return;
    return {
      migrations: { supported: false as const, name: "JSONDB" },
    };
  }

  async #read(): Promise<Data> {
    if (process.env.PRIMATE_MIGRATION_TEST_CONNECTION_FAIL === "1") {
      throw new Error("fixture connection failed");
    }
    try {
      return JSON.parse(await readFile(this.file, "utf8"), (key, value) =>
        key === "applied" || key === "acquired" ? new Date(value) : value,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }

  async #write(data: Data) {
    await writeFile(this.file, JSON.stringify(data));
  }

  schema = {
    create: async (name: string) => {
      const data = await this.#read();
      data[name] ??= [];
      await this.#write(data);
    },
    delete: async (name: string) => {
      const data = await this.#read();
      delete data[name];
      await this.#write(data);
    },
    introspect: async (name: string) => {
      const data = await this.#read();
      if (!Object.hasOwn(data, name)) return null;
      const first = data[name][0];
      if (!is.defined(first)) return { id: [], applied: ["datetime"] };
      return {
        id: [is.string(first.id) ? "string" : "u16"],
        applied: ["datetime"],
      };
    },
    alter: async () => undefined,
  };

  async close() {
    if (is.defined(this.keepalive)) clearInterval(this.keepalive);
    const close_file = process.env.PRIMATE_MIGRATION_TEST_CLOSE_FILE;
    if (is.defined(close_file)) await writeFile(close_file, "closed");
  }

  async create(
    as: { table: string; pk?: string | null },
    record: Record<string, unknown>,
  ) {
    const data = await this.#read();
    data[as.table] ??= [];
    const failing_id = process.env.PRIMATE_MIGRATION_TEST_INSERT_FAIL_ID;
    if (String(record.id) === failing_id) {
      throw new Error("fixture migration insert failed");
    }
    if (is.string(as.pk) && data[as.table].some(row =>
      row[as.pk!] === record[as.pk!])) {
      throw new Error(`${as.pk} already exists`);
    }
    data[as.table].push(record);
    await this.#write(data);
    return record;
  }

  async read(as: { table: string }, args: any) {
    const data = await this.#read();
    let rows = [...data[as.table] ?? []];
    for (const [key, value] of Object.entries(args.where ?? {})) {
      rows = rows.filter(row => row[key] === value);
    }
    if (is.defined(args.sort)) {
      const [key, direction] = Object.entries(args.sort)[0] as [string, string];
      rows.sort((a, b) => Number(a[key]) - Number(b[key]));
      if (direction === "desc") rows.reverse();
    }
    if (is.defined(args.limit)) rows = rows.slice(0, args.limit);
    return args.count === true ? rows.length : rows;
  }

  async update() {
    return 0;
  }

  async delete(
    as: { table: string },
    args: { where: Record<string, unknown> },
  ) {
    const data = await this.#read();
    const rows = data[as.table] ?? [];
    const retained = rows.filter(row => !Object.entries(args.where)
      .every(([key, value]) => row[key] === value));
    data[as.table] = retained;
    await this.#write(data);
    return rows.length - retained.length;
  }
}
