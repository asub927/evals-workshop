/**
 * Assigns every question in data/questions/bank.json to one of the four golden
 * rings (see lib/ledger/split.ts for the rule) and writes data/golden/:
 *
 *   golden-set.json  every question, server-side set
 *   public.json      seed + abstention + adversarial questions, safe to ship
 *   sealed.json      held-out questions only
 *
 * Usage: pnpm split [-- --bank <file> --out <dir>]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { BankSchema } from "../lib/ledger/schemas";
import { splitBank } from "../lib/ledger/split";

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (!value) throw new Error(`missing value for ${flag}`);
  return value;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const bankFile = path.resolve(argValue(args, "--bank") ?? path.join("data", "questions", "bank.json"));
  const outDir = path.resolve(argValue(args, "--out") ?? path.join("data", "golden"));

  const bank = BankSchema.parse(JSON.parse(await readFile(bankFile, "utf8")) as unknown);
  const { golden, publicSet, sealed } = splitBank(bank);
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "golden-set.json"), `${JSON.stringify(golden, null, 2)}\n`, "utf8");
  await writeFile(path.join(outDir, "public.json"), `${JSON.stringify(publicSet, null, 2)}\n`, "utf8");
  await writeFile(path.join(outDir, "sealed.json"), `${JSON.stringify(sealed, null, 2)}\n`, "utf8");

  const c = golden.counts;
  console.log(`golden set  ${golden.questions.length} questions → ${path.relative(process.cwd(), outDir)}/`);
  console.log(`  seed ${c.seed} · held-out ${c["held-out"]} · abstention ${c.abstention} · adversarial ${c.adversarial}`);
  console.log(`  shipped public.json ${publicSet.questions.length} · sealed.json ${sealed.questions.length}`);
  if (sealed.questions.length > 0) {
    console.log(`  held-out ids: ${sealed.questions.map((question) => question.id).join(", ")}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
