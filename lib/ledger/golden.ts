import { readFile } from "node:fs/promises";
import path from "node:path";
import { goldenDir } from "./paths";
import {
  BankSchema,
  GoldenSetFileSchema,
  type Bank,
  type GoldenSetFile,
  type Question,
} from "./schemas";

async function readJson(file: string): Promise<unknown> {
  const text = await readFile(file, "utf8");
  return JSON.parse(text) as unknown;
}

/** Reads `data/golden/golden-set.json` — the sealed set, labels included. Server-side only. */
export async function loadGoldenSet(): Promise<GoldenSetFile> {
  const file = path.join(goldenDir(), "golden-set.json");
  return GoldenSetFileSchema.parse(await readJson(file));
}

/** Finds one golden question by id (for POST /api/grade). */
export async function findGoldenQuestion(id: string): Promise<Question | null> {
  const golden = await loadGoldenSet();
  return golden.questions.find((question) => question.id === id) ?? null;
}

/** Reads the authored question bank (`data/questions/bank.json`), before splits. */
export async function loadQuestionBank(file = path.join(process.cwd(), "data", "questions", "bank.json")): Promise<Bank> {
  return BankSchema.parse(await readJson(file));
}

/**
 * Browser-safe view of a question: never carries the golden label. The lab UI
 * receives seed + abstention + adversarial questions through this shape;
 * held-out verdicts stay behind POST /api/grade.
 */
export type PublicQuestion = Omit<Question, "label">;

export function toPublicQuestion(question: Question): PublicQuestion {
  const { label: _label, ...rest } = question;
  return rest;
}
