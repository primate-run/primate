import { readFile, writeFile } from "node:fs/promises";

type Data = Record<string, Record<string, unknown>[]>;

export default class TestDB {
  client = undefined;
  private file: string;

  constructor(file: string) {
    this.file = file;
  }

  async #read(): Promise<Data> {
    try {
      return JSON.parse(await readFile(this.file, "utf8"));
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
    introspect: async () => null,
    alter: async () => undefined,
  };

  async close() {}

  async create(as: { table: string }, record: Record<string, unknown>) {
    const data = await this.#read();
    data[as.table] ??= [];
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
    if (args.sort !== undefined) {
      const [key, direction] = Object.entries(args.sort)[0] as [string, string];
      rows.sort((a, b) => Number(a[key]) - Number(b[key]));
      if (direction === "desc") rows.reverse();
    }
    if (args.limit !== undefined) rows = rows.slice(0, args.limit);
    return args.count === true ? rows.length : rows;
  }

  async update() {
    return 0;
  }

  async delete() {
    return 0;
  }
}
