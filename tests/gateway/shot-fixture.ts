import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deserialize, serialize } from "node:v8";

export function fixtureFile<T>(directory: string, name: string) {
  const file = join(directory, name);
  return {
    read(): T | undefined {
      return existsSync(file) ? deserialize(readFileSync(file)) : undefined;
    },
    write(records: T) {
      writeFileSync(file + ".tmp", serialize(records));
      renameSync(file + ".tmp", file);
    },
  };
}
