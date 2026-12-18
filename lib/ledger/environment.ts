import { readFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "./paths";
import { EnvironmentSchema, type Environment } from "./schemas";

/** Resolve an environment by file path or by id under `data/environments/`. */
export async function loadEnvironment(fileOrId: string): Promise<Environment> {
  const candidates = fileOrId.endsWith(".json")
    ? [path.resolve(fileOrId)]
    : [path.join(dataDir(), "environments", `${fileOrId}.json`), path.join(dataDir(), "environments", fileOrId)];

  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      const text = await readFile(candidate, "utf8");
      return EnvironmentSchema.parse(JSON.parse(text));
    } catch (error) {
      lastError = error;
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  throw new Error(`Environment not found: ${fileOrId} (${String(lastError)})`);
}

/** Validate an in-memory environment object (used by tests). */
export function parseEnvironment(input: unknown): Environment {
  return EnvironmentSchema.parse(input);
}
