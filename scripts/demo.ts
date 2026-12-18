/**
 * `make demo`: run the three-question Apple FY2023 scenario against the
 * environment-seeded demo-3-flaws, show each trial's answer, grade and flaw
 * signatures, and write spans.jsonl + trials.jsonl under data/runs/demo/.
 */
import path from "node:path";
import { checkDemoInvariants, runDemoTrials } from "../lib/ledger/demo";
import { writeJsonl } from "../lib/ledger/jsonl";
import { dataPath } from "../lib/ledger/paths";
import { formatMillions } from "../lib/ledger/scripted-model";

function money(value: number | null, unit: string | null): string {
  if (value === null) return "—";
  return unit === "USD" ? formatMillions(value) : `${value} ${unit ?? ""}`.trim();
}

function pad(text: string, width: number): string {
  return text.length >= width ? `${text.slice(0, width - 1)}…` : text.padEnd(width);
}

async function main(): Promise<void> {
  const results = await runDemoTrials();
  const outDir = dataPath("runs", "demo");
  await writeJsonl(path.join(outDir, "trials.jsonl"), results.map((result) => result.record));
  await writeJsonl(path.join(outDir, "spans.jsonl"), results.flatMap((result) => result.spans));

  console.log("Ledger demo · env demo-3-flaws · replay fixtures + scripted model\n");
  console.log(
    `${pad("#", 3)}${pad("question", 26)}${pad("answer", 23)}${pad("verdict", 26)}${pad("flaws", 30)}${pad("attempts", 9)}spans`,
  );
  console.log("-".repeat(118));
  results.forEach((result, index) => {
    const { record } = result;
    const verdict = record.checks.pass ? "pass" : `FAIL ${record.checks.layer} ${record.checks.reason}`;
    const flaws = record.flaws.length ? record.flaws.map((flaw) => `${flaw.flaw} (${flaw.layer})`).join(", ") : "—";
    const cited = record.answer.citation?.accession ?? "no citation";
    console.log(
      `${pad(String(index + 1), 3)}${pad(record.questionId, 26)}${pad(
        `${money(record.answer.value, record.answer.unit)} · ${cited.slice(-6)}`,
        23,
      )}${pad(verdict, 26)}${pad(flaws, 30)}${pad(String(record.fetchAttempts), 9)}${record.spanCount}`,
    );
  });

  console.log("\nWhat happened");
  for (const result of results) {
    const { record } = result;
    console.log(`  ${record.questionId}`);
    console.log(`    answer   ${money(record.answer.value, record.answer.unit)} · ${record.answer.citation?.accession ?? "—"}`);
    console.log(`    grade    ${record.checks.pass ? "pass" : `${record.checks.layer} ${record.checks.reason}`} · correctness=${record.checks.correctness} provenance=${record.checks.provenance}`);
    console.log(`    tools    ${record.steps} steps · ${record.fetchAttempts} sec.fetch spans · ${record.spanCount} spans total`);
    for (const flaw of record.flaws) console.log(`    flaw     ${flaw.flaw} [${flaw.layer}] ${flaw.summary}`);
  }

  const flawCounts = new Map<string, number>();
  for (const result of results) {
    for (const flaw of result.record.flaws) flawCounts.set(flaw.flaw, (flawCounts.get(flaw.flaw) ?? 0) + 1);
  }
  const passed = results.filter((result) => result.record.checks.pass).length;
  const spanTotal = results.reduce((sum, result) => sum + result.spans.length, 0);
  const tokens = results.reduce((sum, result) => sum + result.record.usage.totalTokens, 0);
  console.log("\nSummary");
  console.log(`  trials      ${results.length} (replay, deterministic)`);
  console.log(`  pass        ${passed} of ${results.length}`);
  console.log(`  wrong value ${results.filter((r) => r.record.checks.layer === "L1").length} (R&D answers the stale cached FY2022 figure)`);
  console.log(`  wrong cite  ${results.filter((r) => r.record.checks.layer === "L2").length} (net income value is right; the cited 10-K is not its source)`);
  console.log(`  flaws       ${[...flawCounts].map(([flaw, count]) => `${flaw} ×${count}`).join(" · ")}`);
  console.log(`  spans       ${spanTotal} spans (${tokens} replay tokens) → ${path.relative(process.cwd(), path.join(outDir, "spans.jsonl"))}`);
  console.log(`              written: trials.jsonl, spans.jsonl`);

  const failures = checkDemoInvariants(results);
  if (failures.length > 0) {
    console.error("\nDemo invariants failed:");
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exitCode = 1;
  } else {
    console.log("\nInvariants hold: 1 pass · 1 wrong value (L1) · 1 drifted citation (L2) · 3 flaw signatures.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
